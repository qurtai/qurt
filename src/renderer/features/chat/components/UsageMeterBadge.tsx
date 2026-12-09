import type { UsageMeterSnapshot } from "@/shared/engine/types";

interface UsageMeterBadgeProps {
  meter: UsageMeterSnapshot | null | undefined;
  isRunning?: boolean;
}

function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${min}m ${rem}s`;
}

export function UsageMeterBadge({ meter, isRunning }: UsageMeterBadgeProps) {
  if (!meter) return null;

  const totalTokens = meter.inputTokens + meter.outputTokens;
  const pct =
    meter.contextWindowTokens > 0
      ? Math.min(100, Math.round((meter.inputTokens / meter.contextWindowTokens) * 100))
      : 0;

  return (
    <div
      role="status"
      aria-label="Live run usage meter"
      className="inline-flex items-center gap-2 rounded-lg border border-n-3 bg-n-2/80 px-2.5 py-1 text-xs text-n-5 dark:border-n-5 dark:bg-n-7/80 dark:text-n-3"
    >
      {isRunning && (
        <span
          aria-hidden="true"
          className="h-2 w-2 rounded-full bg-primary-2 animate-pulse"
        />
      )}
      <span className="font-medium">
        Turn {meter.turn}/{meter.softLimit.maxTurnsPerCheckpoint}
      </span>
      <span className="text-n-4">·</span>
      <span>{formatDuration(meter.elapsedMs)}</span>
      {totalTokens > 0 && (
        <>
          <span className="text-n-4">·</span>
          <span>{pct}% ctx</span>
        </>
      )}
      <span className="text-n-4">·</span>
      <span className="font-medium text-n-7 dark:text-n-1">
        {meter.billingLabel}
      </span>
    </div>
  );
}
