import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const TEXT_EXTENSIONS = new Set([...CODE_EXTENSIONS, ".md", ".json", ".yml", ".yaml"]);
const TEST_FILE_RE = /\.(test|spec)\.[cm]?[jt]sx?$/;

const RENDERER_FORBIDDEN_IMPORT_RE =
  /(?:import\s+(?:type\s+)?[\s\S]*?\s+from\s+|import\s*\(|require\s*\()\s*["'](node:[^"']+|electron)["']/g;

const SHARED_FORBIDDEN_IMPORT_RE =
  /(?:import\s+(?:type\s+)?[\s\S]*?\s+from\s+|import\s*\(|require\s*\()\s*["'](electron)["']/g;

const SECRET_PATTERNS = [
  { name: "Anthropic API key", regex: /\bsk-ant-(?:api\d+-)?[A-Za-z0-9_-]{20,}\b/g },
  { name: "OpenAI API key", regex: /\bsk-(?:proj|svcacct|live)-[A-Za-z0-9_-]{20,}\b/g },
  { name: "Google API key", regex: /\bAIza[0-9A-Za-z_-]{35}\b/g },
];

const ONLY_TEST_RE = /\b(?:describe|it|test)\.only\s*\(/;

function walkFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  const results = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === ".git" || entry.name === ".vite") {
      continue;
    }
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

function toRel(rootDir, filePath) {
  return path.relative(rootDir, filePath).replace(/\\/g, "/");
}

function lineNumberAt(content, index) {
  return content.slice(0, index).split("\n").length;
}

function checkRendererAndSharedImports(rootDir, violations) {
  const rendererDir = path.join(rootDir, "src", "renderer");
  for (const filePath of walkFiles(rendererDir)) {
    const ext = path.extname(filePath);
    if (!CODE_EXTENSIONS.has(ext) || TEST_FILE_RE.test(filePath)) continue;
    const content = fs.readFileSync(filePath, "utf8");
    RENDERER_FORBIDDEN_IMPORT_RE.lastIndex = 0;
    let match;
    while ((match = RENDERER_FORBIDDEN_IMPORT_RE.exec(content)) !== null) {
      violations.push({
        rule: "renderer-boundary",
        file: toRel(rootDir, filePath),
        line: lineNumberAt(content, match.index),
        message: `Forbidden import "${match[1]}" inside src/renderer/`,
      });
    }
  }

  const sharedDir = path.join(rootDir, "src", "shared");
  for (const filePath of walkFiles(sharedDir)) {
    const ext = path.extname(filePath);
    if (!CODE_EXTENSIONS.has(ext) || TEST_FILE_RE.test(filePath)) continue;
    const content = fs.readFileSync(filePath, "utf8");
    SHARED_FORBIDDEN_IMPORT_RE.lastIndex = 0;
    let match;
    while ((match = SHARED_FORBIDDEN_IMPORT_RE.exec(content)) !== null) {
      violations.push({
        rule: "shared-boundary",
        file: toRel(rootDir, filePath),
        line: lineNumberAt(content, match.index),
        message: `Forbidden import "${match[1]}" inside src/shared/`,
      });
    }
  }
}

function checkFocusedTests(rootDir, violations) {
  const roots = [path.join(rootDir, "src"), path.join(rootDir, "scripts")];
  for (const dir of roots) {
    for (const filePath of walkFiles(dir)) {
      if (!TEST_FILE_RE.test(filePath)) continue;
      const lines = fs.readFileSync(filePath, "utf8").split("\n");
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
        if (ONLY_TEST_RE.test(line)) {
          violations.push({
            rule: "no-focused-tests",
            file: toRel(rootDir, filePath),
            line: idx + 1,
            message: "Focused test (.only) must not be committed.",
          });
        }
      });
    }
  }
}

function checkHardcodedSecrets(rootDir, violations) {
  const roots = [
    path.join(rootDir, "src"),
    path.join(rootDir, "docs"),
    path.join(rootDir, "scripts"),
  ];
  for (const dir of roots) {
    for (const filePath of walkFiles(dir)) {
      const ext = path.extname(filePath);
      if (!TEXT_EXTENSIONS.has(ext) || TEST_FILE_RE.test(filePath)) continue;
      const content = fs.readFileSync(filePath, "utf8");
      for (const { name, regex } of SECRET_PATTERNS) {
        regex.lastIndex = 0;
        let match;
        while ((match = regex.exec(content)) !== null) {
          violations.push({
            rule: "no-hardcoded-secrets",
            file: toRel(rootDir, filePath),
            line: lineNumberAt(content, match.index),
            message: `Potential hardcoded ${name} detected.`,
          });
        }
      }
    }
  }
}

function checkSdlcInitiatives(rootDir, violations) {
  const initiativesDir = path.join(rootDir, "docs", "sdlc", "initiatives");
  if (!fs.existsSync(initiativesDir)) return;

  const entries = fs.readdirSync(initiativesDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const intentPath = path.join(initiativesDir, entry.name, "intent.md");
    if (!fs.existsSync(intentPath)) {
      violations.push({
        rule: "sdlc-intent-required",
        file: toRel(rootDir, path.join(initiativesDir, entry.name)),
        line: 1,
        message: "Initiative folder is missing required intent.md.",
      });
      continue;
    }
    const content = fs.readFileSync(intentPath, "utf8").trim();
    if (content.length === 0) {
      violations.push({
        rule: "sdlc-intent-required",
        file: toRel(rootDir, intentPath),
        line: 1,
        message: "Initiative intent.md must not be empty.",
      });
    }
  }
}

export function runBoundaryChecks(rootDir) {
  const violations = [];
  checkRendererAndSharedImports(rootDir, violations);
  checkFocusedTests(rootDir, violations);
  checkHardcodedSecrets(rootDir, violations);
  checkSdlcInitiatives(rootDir, violations);
  return violations;
}

const isMain =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const rootDir = process.cwd();
  const violations = runBoundaryChecks(rootDir);
  if (violations.length > 0) {
    console.error(`Boundary check failed with ${violations.length} violation(s):`);
    for (const v of violations) {
      console.error(`  [${v.rule}] ${v.file}:${v.line} — ${v.message}`);
    }
    process.exit(1);
  }
  console.log("Boundary checks passed.");
}
