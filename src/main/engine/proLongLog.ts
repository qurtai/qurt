import fs from "node:fs";
import path from "node:path";
import { app } from "electron";
import type { HarnessMode, UsageMeterSnapshot } from "../../shared/engine/types";

export type TranscriptEntryKind =
  | "user"
  | "assistant"
  | "reasoning"
  | "tool_call"
  | "tool_result"
  | "steer"
  | "checkpoint"
  | "approval"
  | "error";

export interface TranscriptEntry {
  seq: number;
  ts: string;
  turn: number;
  kind: TranscriptEntryKind;
  [key: string]: unknown;
}

export interface RunMetaFile {
  runId: string;
  chatId: string;
  providerId: string;
  modelId: string;
  harnessMode: HarnessMode;
  workspaceRoot?: string;
  startedAt: string;
  updatedAt: string;
  status: string;
  meter?: UsageMeterSnapshot;
}

export interface TranscriptSearchMatch {
  line: number;
  seq?: number;
  turn?: number;
  kind?: string;
  excerpt: string;
  entry: Record<string, unknown>;
}

const CONTEXT_HEADER = `# Working Context
<!-- Self-managed by Qurt. Keep active facts, decisions, and next steps concise. -->

`;

const MAX_CONTEXT_READ_CHARS = 12_000;

export function resolveRunDir(options: {
  runId: string;
  workspaceRoot?: string;
  fallbackBaseDir?: string;
}): string {
  const safeRunId = options.runId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (options.workspaceRoot?.trim()) {
    return path.join(options.workspaceRoot.trim(), ".qurt", "runs", safeRunId);
  }
  const base = options.fallbackBaseDir ?? path.join(app.getPath("userData"), "runs");
  return path.join(base, safeRunId);
}

function redactText(text: string, secrets: string[]): string {
  let result = text;
  for (const secret of secrets) {
    if (secret.length >= 8 && result.includes(secret)) {
      result = result.split(secret).join("[REDACTED]");
    }
  }
  return result;
}

export class ProLongLog {
  readonly runDir: string;
  readonly contextPath: string;
  readonly transcriptPath: string;
  readonly metaPath: string;

  private seq = 0;
  private readonly getSecretsToRedact: () => string[];

  constructor(options: {
    runId: string;
    workspaceRoot?: string;
    fallbackBaseDir?: string;
    getSecretsToRedact?: () => string[];
  }) {
    this.runDir = resolveRunDir(options);
    this.contextPath = path.join(this.runDir, "context.md");
    this.transcriptPath = path.join(this.runDir, "transcript.jsonl");
    this.metaPath = path.join(this.runDir, "meta.json");
    this.getSecretsToRedact = options.getSecretsToRedact ?? (() => []);

    fs.mkdirSync(this.runDir, { recursive: true });
    if (!fs.existsSync(this.contextPath)) {
      fs.writeFileSync(this.contextPath, CONTEXT_HEADER, "utf8");
    }
    if (!fs.existsSync(this.transcriptPath)) {
      fs.writeFileSync(this.transcriptPath, "", "utf8");
    }
  }

  append(
    turn: number,
    kind: TranscriptEntryKind,
    fields: Record<string, unknown>,
  ): TranscriptEntry {
    this.seq += 1;
    const entry: TranscriptEntry = {
      seq: this.seq,
      ts: new Date().toISOString(),
      turn,
      kind,
      ...fields,
    };
    const secrets = this.getSecretsToRedact();
    const serialized = redactText(JSON.stringify(entry), secrets);
    fs.appendFileSync(this.transcriptPath, `${serialized}\n`, "utf8");
    return entry;
  }

  readContextSnippet(): string {
    try {
      const content = fs.readFileSync(this.contextPath, "utf8").trim();
      if (!content || content === CONTEXT_HEADER.trim()) {
        return "";
      }
      if (content.length <= MAX_CONTEXT_READ_CHARS) {
        return content;
      }
      return `${content.slice(0, MAX_CONTEXT_READ_CHARS)}\n...[context.md truncated]`;
    } catch {
      return "";
    }
  }

  writeMeta(meta: RunMetaFile): void {
    const tmpPath = `${this.metaPath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(meta, null, 2), "utf8");
    fs.renameSync(tmpPath, this.metaPath);
  }

  readMeta(): RunMetaFile | null {
    try {
      const raw = fs.readFileSync(this.metaPath, "utf8");
      return JSON.parse(raw) as RunMetaFile;
    } catch {
      return null;
    }
  }

  search(
    query: string,
    options?: { kind?: TranscriptEntryKind; regex?: boolean; maxMatches?: number },
  ): TranscriptSearchMatch[] {
    return searchTranscriptFile(this.transcriptPath, query, options);
  }
}

export function searchTranscriptFile(
  transcriptPath: string,
  query: string,
  options?: { kind?: TranscriptEntryKind; regex?: boolean; maxMatches?: number },
): TranscriptSearchMatch[] {
  if (!query.trim() || !fs.existsSync(transcriptPath)) {
    return [];
  }

  const maxMatches = Math.max(1, Math.min(options?.maxMatches ?? 25, 200));
  let matcher: (text: string) => boolean;
  if (options?.regex) {
    const re = new RegExp(query, "i");
    matcher = (text) => re.test(text);
  } else {
    const needle = query.toLowerCase();
    matcher = (text) => text.toLowerCase().includes(needle);
  }

  const raw = fs.readFileSync(transcriptPath, "utf8");
  const lines = raw.split(/\r?\n/);
  const matches: TranscriptSearchMatch[] = [];

  for (let i = 0; i < lines.length && matches.length < maxMatches; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(line) as Record<string, unknown>;
    } catch {
      // Skip corrupt JSONL lines safely
      continue;
    }

    if (options?.kind && parsed.kind !== options.kind) {
      continue;
    }

    if (!matcher(line)) {
      continue;
    }

    matches.push({
      line: i + 1,
      seq: typeof parsed.seq === "number" ? parsed.seq : undefined,
      turn: typeof parsed.turn === "number" ? parsed.turn : undefined,
      kind: typeof parsed.kind === "string" ? parsed.kind : undefined,
      excerpt: line.length > 400 ? `${line.slice(0, 400)}...` : line,
      entry: parsed,
    });
  }

  return matches;
}
