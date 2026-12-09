import os from "node:os";
import type { HarnessMode } from "../../shared/engine/types";

export interface RuntimePromptOptions {
  harnessMode: HarnessMode;
  workspaceRoot?: string;
  contextPath: string;
  transcriptPath: string;
  hasNativeWebSearch: boolean;
  today?: string;
  platform?: NodeJS.Platform;
  shellName?: string;
}

function getDefaultShellLabel(platform: NodeJS.Platform, custom?: string): string {
  if (custom?.trim()) return custom.trim();
  return platform === "win32" ? "powershell.exe" : process.env.SHELL || "/bin/sh";
}

/**
 * Minimal FreeHand + PRO-LONG runtime prompt (~160–200 words).
 * Describes the runtime environment without rigid prescriptive workflow scripts.
 */
export function buildRuntimePrompt(options: RuntimePromptOptions): string {
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const platform = options.platform ?? os.platform();
  const shellLabel = getDefaultShellLabel(platform, options.shellName);
  const workspaceLine = options.workspaceRoot?.trim()
    ? `Workspace root: ${options.workspaceRoot.trim()}`
    : "Workspace root: (none attached — ask the user to pick a workspace folder if local file or shell access is needed)";

  const searchLine = options.hasNativeWebSearch
    ? "Web search is available natively when live or recent information is needed."
    : "Use web_search and web_fetch when live or recent information is needed.";

  const guidedAddendum =
    options.harnessMode === "guided"
      ? "\nGuided helpers are also available: read_file, write_file, and search_transcript for direct file I/O and transcript lookup without complex shell quoting."
      : "";

  return `You are Qurt, a calm, capable desktop AI coworker. Be direct, accurate, and concise.

Environment:
- Date: ${today}
- OS / Shell: ${platform} (${shellLabel})
- ${workspaceLine}
- Working context file: ${options.contextPath}
- Append-only interaction log: ${options.transcriptPath}

Tools & Memory:
- Use exec to run workspace-scoped shell commands or short scripts; choose timeoutSec (default 60s, max 600s) to fit the command.
- Keep active facts, plans, and key findings in working context (${options.contextPath}) by reading or updating it directly.
- Full lossless turn history is appended to ${options.transcriptPath}. On long tasks, query it programmatically with shell scripts instead of guessing earlier outputs.
- ${searchLine}${guidedAddendum}

Meter & Safety:
- Each turn includes a [meter: ...] header showing turn count, elapsed time, context usage, and budget/plan. Pace work cleanly and respect soft checkpoints.
- Stay inside the workspace root. Destructive, elevated, network, or out-of-workspace commands pause for user confirmation.`;
}
