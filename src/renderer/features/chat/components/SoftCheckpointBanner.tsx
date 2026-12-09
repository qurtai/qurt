import { Button } from "@/components/ui/button";
import type { PendingCheckpointSnapshot } from "@/shared/engine/types";

interface SoftCheckpointBannerProps {
  checkpoint: PendingCheckpointSnapshot;
  onContinue: () => void;
  onStop: () => void;
}

export function SoftCheckpointBanner({
  checkpoint,
  onContinue,
  onStop,
}: SoftCheckpointBannerProps) {
  const { meter } = checkpoint;
  const nextTurns = meter.softLimit.maxTurnsPerCheckpoint;
  const costText =
    meter.estimatedCostUsd !== null
      ? ` ($${meter.estimatedCostUsd.toFixed(2)} spent)`
      : ` (${meter.billingLabel})`;

  return (
    <div
      role="region"
      aria-label="Run checkpoint"
      className="mx-10 mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary-1/30 bg-primary-1/5 px-5 py-3.5 2xl:mx-6 md:mx-4"
    >
      <div className="min-w-0 flex-1">
        <div className="base2 font-semibold text-n-7 dark:text-n-1">
          Check-in paused
        </div>
        <p className="caption1 mt-0.5 text-n-5 dark:text-n-3">
          Qurt has completed {meter.turn} turns{costText}. Keep going?
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Button type="button" variant="outline" size="sm" onClick={onStop}>
          Stop here
        </Button>
        <Button type="button" size="sm" onClick={onContinue}>
          Continue (+{nextTurns} turns)
        </Button>
      </div>
    </div>
  );
}
