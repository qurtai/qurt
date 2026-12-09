// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

vi.mock("electron", () => ({
  app: { getPath: () => tmpdir() },
}));

import { ProLongLog, searchTranscriptFile } from "./proLongLog";

describe("ProLongLog", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(tmpdir(), "qurt-prolong-"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("initializes workspace run directory with context.md, transcript.jsonl, and meta.json", () => {
    const log = new ProLongLog({
      runId: "run-abc",
      workspaceRoot: tempDir,
    });

    expect(log.runDir).toBe(path.join(tempDir, ".qurt", "runs", "run-abc"));
    expect(fs.existsSync(log.contextPath)).toBe(true);
    expect(fs.existsSync(log.transcriptPath)).toBe(true);
    expect(log.readContextSnippet()).toBe("");

    fs.appendFileSync(log.contextPath, "- Invoice total: $12,400\n", "utf8");
    expect(log.readContextSnippet()).toContain("Invoice total: $12,400");
  });

  it("appends 120+ entries losslessly, scrubs secrets, and searches programmatically", () => {
    const secret = "super-secret-token-99887766";
    const log = new ProLongLog({
      runId: "run-search",
      workspaceRoot: tempDir,
      getSecretsToRedact: () => [secret],
    });

    for (let i = 1; i <= 120; i++) {
      log.append(i, i % 2 === 0 ? "tool_result" : "assistant", {
        content:
          i === 17
            ? `Special needle ALPHA-7721 with leaked ${secret}`
            : `Regular entry #${i}`,
      });
    }

    const raw = fs.readFileSync(log.transcriptPath, "utf8");
    expect(raw).not.toContain(secret);
    expect(raw).toContain("[REDACTED]");

    const matches = log.search("ALPHA-7721");
    expect(matches).toHaveLength(1);
    expect(matches[0].turn).toBe(17);
    expect(matches[0].seq).toBe(17);
  });

  it("skips corrupt JSONL lines safely without throwing", () => {
    const log = new ProLongLog({
      runId: "run-corrupt",
      workspaceRoot: tempDir,
    });

    log.append(1, "user", { content: "hello" });
    fs.appendFileSync(log.transcriptPath, "{corrupt json line\n\n", "utf8");
    log.append(2, "assistant", { content: "recovered token ZETA-99" });

    const matches = searchTranscriptFile(log.transcriptPath, "ZETA-99");
    expect(matches).toHaveLength(1);
    expect(matches[0].turn).toBe(2);
  });
});
