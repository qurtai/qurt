// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runBoundaryChecks } from "./check-boundaries.mjs";

function writeFixture(root: string, relPath: string, content: string): void {
  const fullPath = join(root, relPath);
  mkdirSync(join(fullPath, ".."), { recursive: true });
  writeFileSync(fullPath, content, "utf8");
}

describe("check-boundaries", () => {
  let tempRoot: string;

  beforeEach(() => {
    tempRoot = mkdtempSync(join(tmpdir(), "qurt-boundaries-test-"));
  });

  afterEach(() => {
    rmSync(tempRoot, { recursive: true, force: true });
  });

  it("passes on a clean repository layout", () => {
    writeFixture(tempRoot, "src/renderer/App.tsx", 'export const App = () => "ok";\n');
    writeFixture(tempRoot, "src/shared/ipc/channels.ts", 'export const CH = "ch";\n');
    writeFixture(tempRoot, "src/renderer/App.test.tsx", 'it("works", () => {});\n');
    writeFixture(tempRoot, "docs/sdlc/initiatives/001-demo/intent.md", "# Intent: Demo\n");

    expect(runBoundaryChecks(tempRoot)).toEqual([]);
  });

  it("flags node:* and electron imports inside src/renderer/", () => {
    writeFixture(
      tempRoot,
      "src/renderer/bad.ts",
      'import fs from "node:fs";\nimport { ipcRenderer } from "electron";\nexport { fs, ipcRenderer };\n',
    );

    const violations = runBoundaryChecks(tempRoot);
    expect(violations).toHaveLength(2);
    expect(violations.map((v) => v.rule)).toEqual(["renderer-boundary", "renderer-boundary"]);
  });

  it("flags electron imports inside src/shared/", () => {
    writeFixture(
      tempRoot,
      "src/shared/bad.ts",
      'import { app } from "electron";\nexport const p = app;\n',
    );

    const violations = runBoundaryChecks(tempRoot);
    expect(violations).toHaveLength(1);
    expect(violations[0].rule).toBe("shared-boundary");
  });

  it("flags focused .only tests", () => {
    const focusedCall = `${["it", "only"].join(".")}("focused", () => {});\n`;
    writeFixture(tempRoot, "src/renderer/sample.test.ts", focusedCall);

    const violations = runBoundaryChecks(tempRoot);
    expect(violations).toHaveLength(1);
    expect(violations[0].rule).toBe("no-focused-tests");
  });

  it("flags potential hardcoded API secrets outside test files", () => {
    const fakeKey = `${["sk", "ant", "api03"].join("-")}-${"A".repeat(28)}`;
    writeFixture(tempRoot, "src/main/leak.ts", `export const key = "${fakeKey}";\n`);

    const violations = runBoundaryChecks(tempRoot);
    expect(violations).toHaveLength(1);
    expect(violations[0].rule).toBe("no-hardcoded-secrets");
  });

  it("flags initiative directories missing intent.md or with empty intent.md", () => {
    mkdirSync(join(tempRoot, "docs/sdlc/initiatives/002-missing"), { recursive: true });
    writeFixture(tempRoot, "docs/sdlc/initiatives/003-empty/intent.md", "   \n");

    const violations = runBoundaryChecks(tempRoot);
    expect(violations).toHaveLength(2);
    expect(violations.every((v) => v.rule === "sdlc-intent-required")).toBe(true);
  });
});
