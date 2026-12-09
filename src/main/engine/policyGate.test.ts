// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { evaluateShellCommand, validateWorkspacePath } from "./policyGate";

describe("policyGate", () => {
  let workspaceDir: string;
  let outsideDir: string;

  beforeEach(() => {
    workspaceDir = mkdtempSync(path.join(tmpdir(), "qurt-policy-ws-"));
    outsideDir = mkdtempSync(path.join(tmpdir(), "qurt-policy-out-"));
    fs.writeFileSync(path.join(workspaceDir, "notes.txt"), "hello", "utf8");
    fs.writeFileSync(path.join(outsideDir, "secret.txt"), "outside", "utf8");
  });

  afterEach(() => {
    rmSync(workspaceDir, { recursive: true, force: true });
    rmSync(outsideDir, { recursive: true, force: true });
  });

  it("allows safe workspace-contained paths and commands", () => {
    const pathCheck = validateWorkspacePath("notes.txt", workspaceDir);
    expect(pathCheck.ok).toBe(true);

    const newNestedCheck = validateWorkspacePath("reports/q3.md", workspaceDir);
    expect(newNestedCheck.ok).toBe(true);

    const cmdCheck = evaluateShellCommand({
      command: "node -e \"console.log('hi')\"",
      workspaceRoot: workspaceDir,
    });
    expect(cmdCheck.decision).toBe("allow");
  });

  it("rejects ../ traversal and escapes in validateWorkspacePath and cwd", () => {
    const escaped = validateWorkspacePath("../outside.txt", workspaceDir);
    expect(escaped.ok).toBe(false);

    const cwdEscape = evaluateShellCommand({
      command: "ls",
      cwd: outsideDir,
      workspaceRoot: workspaceDir,
    });
    expect(cwdEscape.decision).toBe("deny");
  });

  it("detects symlink escapes pointing outside workspaceRoot", () => {
    const linkPath = path.join(workspaceDir, "escape-link");
    try {
      fs.symlinkSync(outsideDir, linkPath, "junction");
    } catch {
      // Skip symlink creation assertion only if OS disallows symlinks/junctions
      return;
    }

    const check = validateWorkspacePath(
      path.join("escape-link", "secret.txt"),
      workspaceDir,
    );
    expect(check.ok).toBe(false);
  });

  it("denies catastrophic system commands outright", () => {
    for (const cmd of [
      "",
      "rm -rf /",
      "dd if=/dev/zero of=/dev/sda",
      "cat /etc/shadow",
      "chromium --no-sandbox",
    ]) {
      const res = evaluateShellCommand({
        command: cmd,
        workspaceRoot: workspaceDir,
      });
      expect(res.decision).toBe("deny");
    }
  });

  it("pauses with Risk Card (ask) for destructive, elevated, network, .env, or out-of-workspace commands", () => {
    const cases = [
      "rm -rf ./dist",
      "Remove-Item -Recurse -Force ./build",
      "sudo apt update",
      "curl https://example.com",
      "cat .env",
      "cat ../secret.txt",
    ];
    for (const cmd of cases) {
      const res = evaluateShellCommand({
        command: cmd,
        workspaceRoot: workspaceDir,
      });
      expect(res.decision).toBe("ask");
      if (res.decision === "ask") {
        expect(res.title.length).toBeGreaterThan(3);
        expect(res.reason.length).toBeGreaterThan(5);
      }
    }
  });
});
