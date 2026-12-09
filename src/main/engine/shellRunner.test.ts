// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildScrubbedEnv, runScopedShell } from "./shellRunner";

describe("shellRunner", () => {
  let workspaceDir: string;

  beforeEach(() => {
    workspaceDir = mkdtempSync(path.join(tmpdir(), "qurt-shell-"));
  });

  afterEach(() => {
    try {
      rmSync(workspaceDir, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // Windows may briefly retain cwd handle after forced kill
    }
  });

  it("scrubs provider API keys and tokens from child process environment", () => {
    const scrubbed = buildScrubbedEnv({
      PATH: "/usr/bin",
      HOME: "/home/user",
      OPENAI_API_KEY: "secret-openai",
      ANTHROPIC_API_KEY: "secret-anthropic",
      GOOGLE_GENERATIVE_AI_API_KEY: "secret-google",
      XAI_API_KEY: "secret-xai",
      OPENROUTER_API_KEY: "secret-openrouter",
      QURT_OAUTH_TOKEN: "secret-qurt",
      CUSTOM_ACCESS_TOKEN: "secret-custom",
      SAFE_SETTING: "keep-me",
    });

    expect(scrubbed.SAFE_SETTING).toBe("keep-me");
    expect(scrubbed.OPENAI_API_KEY).toBeUndefined();
    expect(scrubbed.ANTHROPIC_API_KEY).toBeUndefined();
    expect(scrubbed.GOOGLE_GENERATIVE_AI_API_KEY).toBeUndefined();
    expect(scrubbed.XAI_API_KEY).toBeUndefined();
    expect(scrubbed.OPENROUTER_API_KEY).toBeUndefined();
    expect(scrubbed.QURT_OAUTH_TOKEN).toBeUndefined();
    expect(scrubbed.CUSTOM_ACCESS_TOKEN).toBeUndefined();
  });

  it("runs a workspace command and verifies sensitive env vars are absent inside child process", async () => {
    const result = await runScopedShell({
      command: `node -e "console.log(JSON.stringify({ openai: process.env.OPENAI_API_KEY || null, safe: process.env.QURT_SAFE_FLAG || null }))"`,
      cwd: workspaceDir,
      envSource: {
        ...process.env,
        OPENAI_API_KEY: "must-not-leak-12345678",
        QURT_SAFE_FLAG: "visible",
      },
    });

    expect(result.exitCode).toBe(0);
    expect(result.timedOut).toBe(false);
    expect(result.aborted).toBe(false);
    const parsed = JSON.parse(result.stdout.trim()) as {
      openai: string | null;
      safe: string | null;
    };
    expect(parsed.openai).toBeNull();
    expect(parsed.safe).toBe("visible");
  });

  it("enforces model-chosen timeoutSec cleanly", async () => {
    const result = await runScopedShell({
      command: `node -e "setTimeout(() => console.log('late'), 5000)"`,
      cwd: workspaceDir,
      timeoutSec: 1,
    });

    expect(result.timedOut).toBe(true);
    expect(result.stdout).not.toContain("late");
  });

  it("supports AbortSignal cancellation", async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 300);

    const result = await runScopedShell({
      command: `node -e "setTimeout(() => console.log('never'), 10000)"`,
      cwd: workspaceDir,
      timeoutSec: 30,
      signal: controller.signal,
    });

    expect(result.aborted).toBe(true);
  });

  it("truncates oversized stdout cleanly at maxOutputBytes", async () => {
    const result = await runScopedShell({
      command: `node -e "process.stdout.write('A'.repeat(2000))"`,
      cwd: workspaceDir,
      maxOutputBytes: 200,
    });

    expect(result.exitCode).toBe(0);
    expect(result.truncated).toBe(true);
    expect(result.stdout).toContain("[output truncated]");
  });
});
