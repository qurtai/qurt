import { estimateCostUsd } from "../../shared/auth/catalog";
import type { ModelPricing } from "../../shared/auth/types";
import {
  DEFAULT_SOFT_LIMIT,
  type BillingKind,
  type SoftLimitConfig,
  type UsageMeterSnapshot,
} from "../../shared/engine/types";

export interface UsageMeterOptions {
  billingKind: BillingKind;
  billingLabel?: string;
  contextWindowTokens: number;
  pricing?: ModelPricing;
  softLimit?: Partial<SoftLimitConfig>;
  startedAtMs?: number;
}

function formatCompactTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function formatElapsed(ms: number): string {
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${min}m${rem}s`;
}

export class UsageMeter {
  private readonly billingKind: BillingKind;
  private readonly baseBillingLabel: string;
  private readonly contextWindowTokens: number;
  private readonly pricing?: ModelPricing;
  private readonly softLimit: SoftLimitConfig;
  private readonly startedAtMs: number;

  private turn = 0;
  private inputTokens = 0;
  private outputTokens = 0;
  private cachedInputTokens = 0;
  private lastTurnInputTokens = 0;
  private estimatedCostUsd = 0;

  private nextTurnCheckpoint: number;
  private nextUsdCheckpoint: number | null;

  constructor(options: UsageMeterOptions) {
    this.billingKind = options.billingKind;
    this.baseBillingLabel =
      options.billingLabel ??
      (options.billingKind === "subscription"
        ? "ChatGPT Plan"
        : options.billingKind === "local"
          ? "Local"
          : "$0.000");
    this.contextWindowTokens = Math.max(1, options.contextWindowTokens);
    this.pricing = options.pricing;
    this.softLimit = {
      maxTurnsPerCheckpoint:
        options.softLimit?.maxTurnsPerCheckpoint ??
        DEFAULT_SOFT_LIMIT.maxTurnsPerCheckpoint,
      maxUsdPerCheckpoint:
        options.softLimit?.maxUsdPerCheckpoint ??
        DEFAULT_SOFT_LIMIT.maxUsdPerCheckpoint,
    };
    this.startedAtMs = options.startedAtMs ?? Date.now();
    this.nextTurnCheckpoint = this.softLimit.maxTurnsPerCheckpoint;
    this.nextUsdCheckpoint =
      this.billingKind === "api-key" &&
      typeof this.softLimit.maxUsdPerCheckpoint === "number" &&
      this.softLimit.maxUsdPerCheckpoint > 0
        ? this.softLimit.maxUsdPerCheckpoint
        : null;
  }

  recordTurn(usage?: {
    inputTokens?: number;
    outputTokens?: number;
    cachedInputTokens?: number;
  }): UsageMeterSnapshot {
    this.turn += 1;
    const input = Math.max(0, usage?.inputTokens ?? 0);
    const output = Math.max(0, usage?.outputTokens ?? 0);
    const cached = Math.max(0, usage?.cachedInputTokens ?? 0);

    this.inputTokens += input;
    this.outputTokens += output;
    this.cachedInputTokens += cached;
    this.lastTurnInputTokens = input;

    if (this.billingKind === "api-key" && this.pricing) {
      this.estimatedCostUsd = Number(
        (
          this.estimatedCostUsd +
          estimateCostUsd(this.pricing, {
            inputTokens: input,
            outputTokens: output,
            cachedInputTokens: cached,
          })
        ).toFixed(6),
      );
    }

    return this.snapshot();
  }

  checkSoftLimit(): "turns" | "cost" | null {
    if (this.turn > 0 && this.turn >= this.nextTurnCheckpoint) {
      return "turns";
    }
    if (
      this.nextUsdCheckpoint !== null &&
      this.estimatedCostUsd >= this.nextUsdCheckpoint
    ) {
      return "cost";
    }
    return null;
  }

  advanceCheckpoint(): void {
    if (this.turn >= this.nextTurnCheckpoint) {
      this.nextTurnCheckpoint =
        this.turn + this.softLimit.maxTurnsPerCheckpoint;
    }
    if (
      this.nextUsdCheckpoint !== null &&
      this.estimatedCostUsd >= this.nextUsdCheckpoint &&
      typeof this.softLimit.maxUsdPerCheckpoint === "number"
    ) {
      this.nextUsdCheckpoint = Number(
        (this.estimatedCostUsd + this.softLimit.maxUsdPerCheckpoint).toFixed(6),
      );
    }
  }

  snapshot(nowMs = Date.now()): UsageMeterSnapshot {
    const costValue =
      this.billingKind === "api-key" ? this.estimatedCostUsd : null;
    const billingLabel =
      this.billingKind === "api-key"
        ? `$${this.estimatedCostUsd.toFixed(3)}`
        : this.baseBillingLabel;

    return {
      turn: this.turn,
      elapsedMs: Math.max(0, nowMs - this.startedAtMs),
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
      cachedInputTokens: this.cachedInputTokens,
      contextWindowTokens: this.contextWindowTokens,
      estimatedCostUsd: costValue,
      billingLabel,
      softLimit: { ...this.softLimit },
    };
  }

  formatMeterHeader(nowMs = Date.now()): string {
    const snap = this.snapshot(nowMs);
    const nextTurn = this.turn + 1;
    const pct = Math.min(
      100,
      Math.round((this.lastTurnInputTokens / this.contextWindowTokens) * 100),
    );
    const billingPart =
      this.billingKind === "api-key" && this.nextUsdCheckpoint !== null
        ? `cost $${this.estimatedCostUsd.toFixed(3)} / $${this.nextUsdCheckpoint.toFixed(2)}`
        : `plan ${snap.billingLabel}`;

    return `[meter: turn ${nextTurn}/${this.nextTurnCheckpoint} | elapsed ${formatElapsed(snap.elapsedMs)} | context ${formatCompactTokens(this.lastTurnInputTokens)}/${formatCompactTokens(this.contextWindowTokens)} (${pct}%) | ${billingPart}]`;
  }
}
