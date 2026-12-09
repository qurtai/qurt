import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SoftCheckpointBanner } from "./SoftCheckpointBanner";
import { DEFAULT_SOFT_LIMIT } from "@/shared/engine/types";

describe("SoftCheckpointBanner", () => {
  it("displays turn/spend summary and invokes Continue and Stop handlers", () => {
    const onContinue = vi.fn();
    const onStop = vi.fn();

    render(
      <SoftCheckpointBanner
        checkpoint={{
          checkpointId: "cp-1",
          reason: "turns",
          meter: {
            turn: 25,
            elapsedMs: 120_000,
            inputTokens: 50_000,
            outputTokens: 10_000,
            cachedInputTokens: 0,
            contextWindowTokens: 200_000,
            estimatedCostUsd: 0.48,
            billingLabel: "$0.480",
            softLimit: DEFAULT_SOFT_LIMIT,
          },
        }}
        onContinue={onContinue}
        onStop={onStop}
      />,
    );

    expect(
      screen.getByText(/Qurt has completed 25 turns \(\$0\.48 spent\)\. Keep going\?/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Continue \(\+25 turns\)/i }));
    expect(onContinue).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Stop here/i }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });
});
