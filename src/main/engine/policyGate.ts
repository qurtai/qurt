import fs from "node:fs";
import path from "node:path";

export type PolicyDecision =
  | { decision: "allow" }
  | {
      decision: "ask";
      title: string;
      reason: string;
      commandPreview: string;
      riskLevel: "medium" | "high";
    }
  | {
      decision: "deny";
      reason: string;
    };

export interface WorkspacePathCheck {
  ok: boolean;
  resolvedPath?: string;
  reason?: string;
}

const CATASTROPHIC_DENY_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(?:\/|~|\$HOME|C:\\|\*)(?=$|\s|["'])/i,
    reason: "This command would permanently erase system or home files.",
  },
  {
    re: /\brm\s+-[a-z]*f[a-z]*r[a-z]*\s+(?:\/|~|\$HOME|C:\\|\*)(?=$|\s|["'])/i,
    reason: "This command would permanently erase system or home files.",
  },
  {
    re: /\b(?:mkfs|fdisk|diskpart|format\s+[a-z]:)\b/i,
    reason: "Disk formatting commands are blocked for safety.",
  },
  {
    re: /\bdd\s+if=/i,
    reason: "Raw disk write commands are blocked for safety.",
  },
  {
    re: /\/etc\/shadow\b/i,
    reason: "Reading system password files is blocked for safety.",
  },
  {
    re: /\bpasswd\b/i,
    reason: "Changing system passwords is blocked for safety.",
  },
  {
    re: /--no-sandbox|--disable-[a-z-]+security/i,
    reason: "Disabling security sandboxes is blocked.",
  },
];

const RISK_ASK_PATTERNS: Array<{
  re: RegExp;
  title: string;
  reason: string;
  riskLevel: "medium" | "high";
}> = [
  {
    re: /\b(?:sudo|su|runas)\b/i,
    title: "Run command with elevated permissions",
    reason: "This command asks for administrator permissions on your computer.",
    riskLevel: "high",
  },
  {
    re: /\b(?:rm\s+-[a-z]*(?:r|f)|rmdir\s+\/s|remove-item\b[^\n]*-recurse|del\s+\/s)\b/i,
    title: "Delete files or folders",
    reason: "This command permanently removes files inside your workspace.",
    riskLevel: "high",
  },
  {
    re: /\bgit\s+(?:reset\s+--hard|clean\s+-[a-z]*f|push\s+--force|push\s+-f)\b/i,
    title: "Overwrite or remove tracked changes",
    reason: "This action can discard unsaved work or overwrite remote history.",
    riskLevel: "high",
  },
  {
    re: /\b(?:chmod|chown|icacls|takeown)\b/i,
    title: "Change file permissions",
    reason: "This command modifies access permissions on files or folders.",
    riskLevel: "medium",
  },
  {
    re: /\b(?:curl|wget|invoke-webrequest|invoke-restmethod|iwr|ssh|scp|sftp|nc|ncat|netcat)\b/i,
    title: "Connect to a network or remote machine",
    reason: "This command sends or downloads data over the network.",
    riskLevel: "medium",
  },
  {
    re: /(?:^|[\s"'/\\])\.env(?:\.[a-z0-9_-]+)?(?=$|[\s"'/\\])|\b(?:printenv|Get-ChildItem\s+Env:)\b/i,
    title: "Inspect environment or secret configuration",
    reason: "This command may read sensitive configuration values.",
    riskLevel: "high",
  },
];

function canonicalizeForContainment(targetPath: string): string {
  const abs = path.resolve(targetPath);
  try {
    return fs.realpathSync(abs);
  } catch {
    // Target does not exist yet: canonicalize nearest existing ancestor
    const parts: string[] = [];
    let current = abs;
    while (!fs.existsSync(current)) {
      const parent = path.dirname(current);
      if (parent === current) break;
      parts.unshift(path.basename(current));
      current = parent;
    }
    let base: string;
    try {
      base = fs.realpathSync(current);
    } catch {
      base = path.resolve(current);
    }
    return path.join(base, ...parts);
  }
}

export function isPathInsideRoot(candidate: string, root: string): boolean {
  const rel = path.relative(root, candidate);
  if (rel === "") return true;
  return !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function validateWorkspacePath(
  targetPath: string,
  workspaceRoot: string,
): WorkspacePathCheck {
  if (!workspaceRoot?.trim()) {
    return {
      ok: false,
      reason: "No workspace folder is selected for this conversation.",
    };
  }

  let canonicalRoot: string;
  try {
    canonicalRoot = fs.realpathSync(path.resolve(workspaceRoot));
  } catch {
    canonicalRoot = path.resolve(workspaceRoot);
  }

  const candidateRaw = path.isAbsolute(targetPath)
    ? targetPath
    : path.join(canonicalRoot, targetPath);
  const canonicalTarget = canonicalizeForContainment(candidateRaw);

  if (!isPathInsideRoot(canonicalTarget, canonicalRoot)) {
    return {
      ok: false,
      reason: "This path points outside the selected workspace folder.",
    };
  }

  return { ok: true, resolvedPath: canonicalTarget };
}

function referencesOutsideWorkspace(
  command: string,
  workspaceRoot: string,
): boolean {
  // Parent traversal segments like ../ or ..\
  if (/(?:^|[\s"'=;(])\.\.(?:\/|\\|$)/.test(command)) {
    return true;
  }

  // Home directory tilde reference ~/ or ~\
  if (/(?:^|[\s"'=;(])~(?:\/|\\)/.test(command)) {
    return true;
  }

  // Explicit sensitive/system absolute paths on POSIX or Windows
  const unixAbsMatches = command.match(/(?:^|[\s"'=;(])(\/(?:etc|usr|var|root|home|Users|System|Library|bin|sbin|proc|sys)\b[^\s"';|&]*)/g);
  if (unixAbsMatches) {
    for (const raw of unixAbsMatches) {
      const candidate = raw.trim().replace(/^["'=;(]+/, "");
      const check = validateWorkspacePath(candidate, workspaceRoot);
      if (!check.ok) return true;
    }
  }

  const winAbsMatches = command.match(/[A-Za-z]:\\[^\s"';|&]*/g);
  if (winAbsMatches) {
    for (const candidate of winAbsMatches) {
      const check = validateWorkspacePath(candidate, workspaceRoot);
      if (!check.ok) return true;
    }
  }

  return false;
}

export function evaluateShellCommand(params: {
  command: string;
  cwd?: string;
  workspaceRoot?: string;
}): PolicyDecision {
  const command = params.command.trim();
  if (!command) {
    return { decision: "deny", reason: "Command cannot be empty." };
  }

  if (!params.workspaceRoot?.trim()) {
    return {
      decision: "deny",
      reason:
        "No workspace folder is selected for this conversation. Pick a folder to run workspace commands.",
    };
  }

  // Check explicit cwd containment strictly
  if (params.cwd?.trim()) {
    const cwdCheck = validateWorkspacePath(params.cwd, params.workspaceRoot);
    if (!cwdCheck.ok) {
      return {
        decision: "deny",
        reason: cwdCheck.reason ?? "Working directory escapes the workspace folder.",
      };
    }
  }

  for (const rule of CATASTROPHIC_DENY_PATTERNS) {
    if (rule.re.test(command)) {
      return { decision: "deny", reason: rule.reason };
    }
  }

  for (const rule of RISK_ASK_PATTERNS) {
    if (rule.re.test(command)) {
      return {
        decision: "ask",
        title: rule.title,
        reason: rule.reason,
        commandPreview: command,
        riskLevel: rule.riskLevel,
      };
    }
  }

  if (referencesOutsideWorkspace(command, params.workspaceRoot)) {
    return {
      decision: "ask",
      title: "Access files outside your workspace folder",
      reason:
        "This command references a location outside the folder you shared with Qurt.",
      commandPreview: command,
      riskLevel: "high",
    };
  }

  return { decision: "allow" };
}
