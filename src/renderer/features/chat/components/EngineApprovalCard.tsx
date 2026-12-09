import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PendingApprovalSnapshot } from "@/shared/engine/types";

interface EngineApprovalCardProps {
  approval: PendingApprovalSnapshot;
  onAllow: () => void;
  onReject: () => void;
}

export function EngineApprovalCard({
  approval,
  onAllow,
  onReject,
}: EngineApprovalCardProps) {
  return (
    <div
      role="alertdialog"
      aria-label={approval.title}
      className="mx-10 mb-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-5 py-4 2xl:mx-6 md:mx-4"
    >
      <div className="flex items-start gap-3">
        <ShieldAlert
          aria-hidden="true"
          className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400"
        />
        <div className="min-w-0 flex-1">
          <div className="base2 font-semibold text-n-7 dark:text-n-1">
            {approval.title}
          </div>
          <p className="caption1 mt-1 text-n-5 dark:text-n-3">
            {approval.reason}
          </p>
          <pre className="mt-2.5 overflow-x-auto rounded-lg bg-n-1/80 px-3 py-2 font-mono text-xs text-n-7 dark:bg-n-7 dark:text-n-2">
            {approval.commandPreview}
          </pre>
          <div className="mt-3 flex items-center justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onReject}>
              Reject
            </Button>
            <Button type="button" size="sm" onClick={onAllow}>
              Allow once
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
