import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { UsageMeterBadge } from "./UsageMeterBadge";
import { DEFAULT_SOFT_LIMIT } from "@/shared/engine/types";

describe("UsageMeterBadge", () => {
  it("renders turns, elapsed time, context occupancy, and billing label", () => {
    render(
      <UsageMeterBadge
        isRunning
        meter={{
          turn: 4,
          elapsedMs: 75_000,
          inputTokens: 20_000,
          outputTokens: 3_000,
          cachedInputTokens: 2_000,
          contextWindowTokens: 200_000,
          estimatedCostUsd: 0.042,
          billingLabel: "$0.042",
          softLimit: DEFAULT_SOFT_LIMIT,
        }}
      />,
    );

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.getByText("Turn 4/25")).toBeInTheDocument();
    expect(screen.getByText("1m 15s")).toBeInTheDocument();
    expect(screen.getByText("10% ctx")).toBeInTheDocument();
    expect(screen.getByText("$0.042")).toBeInTheDocument();
  });

  it("renders nothing when meter is null", () => {
    const { container } = render(<UsageMeterBadge meter={null} />);
    expect(container.firstChild).toBeNull();
  });
});
