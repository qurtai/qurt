// @vitest-environment node
import { describe, expect, it } from "vitest";
import { UsageMeter } from "./usageMeter";

describe("UsageMeter", () => {
  it("tracks turns, cost, soft checkpoints, and watermark advancement for API keys", () => {
    const meter = new UsageMeter({
      billingKind: "api-key",
      contextWindowTokens: 200_000,
      pricing: { inputPer1M: 10, outputPer1M: 20 },
      softLimit: { maxTurnsPerCheckpoint: 2, maxUsdPerCheckpoint: 0.5 },
      startedAtMs: 1000,
    });

    expect(meter.formatMeterHeader(5000)).toContain("turn 1/2");
    expect(meter.checkSoftLimit()).toBeNull();

    meter.recordTurn({ inputTokens: 1000, outputTokens: 500 });
    expect(meter.checkSoftLimit()).toBeNull();

    const snap2 = meter.recordTurn({ inputTokens: 1000, outputTokens: 500 });
    expect(snap2.turn).toBe(2);
    expect(snap2.estimatedCostUsd).toBeGreaterThan(0);
    expect(meter.checkSoftLimit()).toBe("turns");

    meter.advanceCheckpoint();
    expect(meter.checkSoftLimit()).toBeNull();
    expect(meter.formatMeterHeader(9000)).toContain("turn 3/4");
  });

  it("triggers cost checkpoint for API keys and ignores USD limits for subscriptions", () => {
    const apiMeter = new UsageMeter({
      billingKind: "api-key",
      contextWindowTokens: 200_000,
      pricing: { inputPer1M: 100, outputPer1M: 100 },
      softLimit: { maxTurnsPerCheckpoint: 25, maxUsdPerCheckpoint: 0.5 },
    });
    apiMeter.recordTurn({ inputTokens: 3000, outputTokens: 3000 });
    expect(apiMeter.checkSoftLimit()).toBe("cost");

    const subMeter = new UsageMeter({
      billingKind: "subscription",
      billingLabel: "ChatGPT Plan",
      contextWindowTokens: 200_000,
      softLimit: { maxTurnsPerCheckpoint: 25, maxUsdPerCheckpoint: 0.5 },
    });
    const snap = subMeter.recordTurn({ inputTokens: 500_000, outputTokens: 500_000 });
    expect(snap.estimatedCostUsd).toBeNull();
    expect(snap.billingLabel).toBe("ChatGPT Plan");
    expect(subMeter.checkSoftLimit()).toBeNull();
  });
});
