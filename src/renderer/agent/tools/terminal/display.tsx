import { cn } from "@/lib/utils";
import { TruncatedOutput } from "@/utils/truncated-output";
import type { ToolDisplayProps } from "../types";

interface ExecOutputShape {
  ok?: boolean;
  denied?: boolean;
  reason?: string;
  exitCode?: number;
  stdout?: string;
  stderr?: string;
  durationMs?: number;
  timedOut?: boolean;
  aborted?: boolean;
  truncated?: boolean;
}

function getCommandText(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const record = input as { command?: string | string[] };
  if (typeof record.command === "string") return record.command;
  if (Array.isArray(record.command)) return record.command.join(" ");
  return "";
}

export function TerminalToolDisplay({
  input,
  output,
  errorText,
}: ToolDisplayProps) {
  const command = getCommandText(input);
  const result = (output && typeof output === "object"
    ? output
    : undefined) as ExecOutputShape | undefined;

  if (!result) {
    return (
      <div className="space-y-2">
        <code className="block rounded bg-muted px-2 py-1 font-mono text-xs">
          {command || "(command)"}
        </code>
        {errorText ? (
          <div className="rounded bg-destructive/10 px-2 py-1 text-xs text-destructive">
            {errorText}
          </div>
        ) : (
          <div className="text-xs text-muted-foreground">Running...</div>
        )}
      </div>
    );
  }

  const badgeLabel = result.denied
    ? "Declined"
    : result.timedOut
      ? "Timed out"
      : result.aborted
        ? "Stopped"
        : result.exitCode === 0 || result.ok
          ? "Done"
          : `Exit ${result.exitCode ?? 1}`;

  const isSuccess = !result.denied && !result.timedOut && !result.aborted && (result.exitCode === 0 || result.ok);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <code className="rounded bg-muted px-1.5 py-0.5 font-mono">
          {command || "(command)"}
        </code>
        <span
          className={cn(
            "rounded px-1.5 py-0.5 text-xs font-medium",
            isSuccess
              ? "bg-green-500/20 text-green-700 dark:text-green-400"
              : "bg-amber-500/20 text-amber-700 dark:text-amber-400",
          )}
        >
          {badgeLabel}
        </span>
        {typeof result.durationMs === "number" && (
          <span className="text-muted-foreground">{result.durationMs}ms</span>
        )}
        {result.truncated && (
          <span className="text-amber-600 dark:text-amber-500">truncated</span>
        )}
      </div>

      <div className="space-y-2 rounded-md border bg-muted/30 p-2 font-mono text-xs">
        {result.stdout && <TruncatedOutput text={result.stdout} />}
        {result.stderr && (
          <TruncatedOutput
            text={result.stderr}
            className="text-amber-700 dark:text-amber-400"
          />
        )}
        {result.reason && !result.stdout && !result.stderr && (
          <div className="text-amber-700 dark:text-amber-400">{result.reason}</div>
        )}
        {!result.stdout && !result.stderr && !result.reason && (
          <div className="text-muted-foreground">No output</div>
        )}
      </div>

      {errorText && (
        <div className="rounded bg-destructive/10 px-2 py-1 text-xs text-destructive">
          {errorText}
        </div>
      )}
    </div>
  );
}
