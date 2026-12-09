import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

export const DEFAULT_SHELL_TIMEOUT_SEC = 60;
export const MAX_SHELL_TIMEOUT_SEC = 600;
export const DEFAULT_MAX_OUTPUT_BYTES = 100_000;

const EXPLICIT_SENSITIVE_ENV_KEYS = new Set([
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "GEMINI_API_KEY",
  "XAI_API_KEY",
  "MOONSHOT_API_KEY",
  "OPENROUTER_API_KEY",
  "BRAVE_API_KEY",
  "EXA_API_KEY",
  "CHATGPT_ACCESS_TOKEN",
  "CHATGPT_REFRESH_TOKEN",
]);

const SENSITIVE_ENV_NAME_RE =
  /(?:^|_)(?:API_KEY|ACCESS_TOKEN|REFRESH_TOKEN|AUTH_TOKEN|CLIENT_SECRET|PRIVATE_KEY)$/i;
const QURT_SENSITIVE_ENV_RE = /^QURT_.*(?:KEY|TOKEN|SECRET)/i;

export function buildScrubbedEnv(
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(sourceEnv)) {
    if (typeof value !== "string") continue;
    const upper = key.toUpperCase();
    if (EXPLICIT_SENSITIVE_ENV_KEYS.has(upper)) continue;
    if (SENSITIVE_ENV_NAME_RE.test(upper)) continue;
    if (QURT_SENSITIVE_ENV_RE.test(upper)) continue;
    clean[key] = value;
  }
  return clean;
}

class OutputAccumulator {
  private bytes = 0;
  private chunks: string[] = [];

  constructor(private readonly maxBytes: number) {}

  append(data: Buffer | string): string {
    const str = typeof data === "string" ? data : data.toString("utf8");
    if (this.bytes >= this.maxBytes) return "";
    const byteLen = Buffer.byteLength(str, "utf8");
    const remaining = this.maxBytes - this.bytes;
    if (byteLen <= remaining) {
      this.chunks.push(str);
      this.bytes += byteLen;
      return str;
    }
    let take = 0;
    let acc = 0;
    for (let i = 0; i < str.length && acc < remaining; i++) {
      acc += Buffer.byteLength(str[i], "utf8");
      take = i + 1;
    }
    const slice = str.slice(0, take);
    this.chunks.push(slice);
    this.bytes = this.maxBytes;
    this.chunks.push("\n...[output truncated]");
    return slice;
  }

  get text(): string {
    return this.chunks.join("");
  }

  get truncated(): boolean {
    return this.bytes >= this.maxBytes;
  }
}

export interface ShellRunOptions {
  command: string;
  cwd: string;
  timeoutSec?: number;
  maxOutputBytes?: number;
  shellOverride?: string;
  signal?: AbortSignal;
  onChunk?: (stream: "stdout" | "stderr", chunk: string) => void;
  envSource?: NodeJS.ProcessEnv;
}

export interface ShellRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  aborted: boolean;
  truncated: boolean;
}

function killProcessTree(pid: number | undefined, proc: ReturnType<typeof spawn>): void {
  if (os.platform() === "win32") {
    if (pid) {
      try {
        const killer = spawn("taskkill", ["/pid", String(pid), "/T", "/F"], {
          windowsHide: true,
          stdio: "ignore",
        });
        killer.unref();
      } catch {
        // ignore and fall back to proc.kill()
      }
    }
    try {
      proc.kill();
    } catch {
      // ignore
    }
    return;
  }

  try {
    proc.kill("SIGTERM");
  } catch {
    // ignore
  }
  setTimeout(() => {
    try {
      proc.kill("SIGKILL");
    } catch {
      // ignore
    }
  }, 1500).unref();
}

function resolveShellInvocation(
  command: string,
  shellOverride?: string,
): { file: string; args: string[] } {
  const custom = shellOverride?.trim();
  if (custom) {
    const base = path.basename(custom).toLowerCase();
    if (base.includes("powershell") || base.includes("pwsh")) {
      return {
        file: custom,
        args: ["-NoProfile", "-NonInteractive", "-Command", command],
      };
    }
    if (base === "cmd.exe" || base === "cmd") {
      return { file: custom, args: ["/d", "/s", "/c", command] };
    }
    return { file: custom, args: ["-c", command] };
  }

  if (os.platform() === "win32") {
    return {
      file: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-Command", command],
    };
  }
  return {
    file: process.env.SHELL || "/bin/sh",
    args: ["-c", command],
  };
}

export async function runScopedShell(
  options: ShellRunOptions,
): Promise<ShellRunResult> {
  const start = Date.now();
  const clampedTimeoutSec = Math.max(
    1,
    Math.min(options.timeoutSec ?? DEFAULT_SHELL_TIMEOUT_SEC, MAX_SHELL_TIMEOUT_SEC),
  );
  const timeoutMs = clampedTimeoutSec * 1000;
  const maxBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;

  if (options.signal?.aborted) {
    return {
      exitCode: -1,
      stdout: "",
      stderr: "Command aborted before start.",
      durationMs: 0,
      timedOut: false,
      aborted: true,
      truncated: false,
    };
  }

  const { file, args } = resolveShellInvocation(
    options.command,
    options.shellOverride,
  );
  const env = buildScrubbedEnv(options.envSource ?? process.env);

  return new Promise<ShellRunResult>((resolve) => {
    let settled = false;
    let timedOut = false;
    let aborted = false;

    const stdoutAcc = new OutputAccumulator(maxBytes);
    const stderrAcc = new OutputAccumulator(maxBytes);

    const proc = spawn(file, args, {
      cwd: options.cwd,
      env,
      windowsHide: true,
    });

    let forceFinishTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleForceFinish = () => {
      if (forceFinishTimer) return;
      forceFinishTimer = setTimeout(() => {
        proc.stdout?.destroy();
        proc.stderr?.destroy();
        finish(-1);
      }, 400);
      forceFinishTimer.unref();
    };

    const onAbort = () => {
      aborted = true;
      killProcessTree(proc.pid, proc);
      scheduleForceFinish();
    };

    options.signal?.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(proc.pid, proc);
      scheduleForceFinish();
    }, timeoutMs);

    const finish = (exitCode: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (forceFinishTimer) clearTimeout(forceFinishTimer);
      options.signal?.removeEventListener("abort", onAbort);
      resolve({
        exitCode,
        stdout: stdoutAcc.text,
        stderr: stderrAcc.text,
        durationMs: Date.now() - start,
        timedOut,
        aborted,
        truncated: stdoutAcc.truncated || stderrAcc.truncated,
      });
    };

    proc.stdout?.on("data", (chunk: Buffer | string) => {
      const appended = stdoutAcc.append(chunk);
      if (appended) options.onChunk?.("stdout", appended);
    });

    proc.stderr?.on("data", (chunk: Buffer | string) => {
      const appended = stderrAcc.append(chunk);
      if (appended) options.onChunk?.("stderr", appended);
    });

    proc.on("error", (err) => {
      stderrAcc.append(err.message || String(err));
      finish(-1);
    });

    proc.on("close", (code) => {
      finish(code ?? -1);
    });
  });
}
