import { z } from "zod";
import { ProviderIdSchema } from "../auth/types";

export const HarnessModeSchema = z.enum(["freehand", "guided"]);
export type HarnessMode = z.infer<typeof HarnessModeSchema>;

export const BillingKindSchema = z.enum(["api-key", "subscription", "local"]);
export type BillingKind = z.infer<typeof BillingKindSchema>;

export const SoftLimitConfigSchema = z.object({
  maxTurnsPerCheckpoint: z.number().int().min(1).max(500),
  maxUsdPerCheckpoint: z.number().min(0).max(1000).optional(),
});
export type SoftLimitConfig = z.infer<typeof SoftLimitConfigSchema>;

export const DEFAULT_SOFT_LIMIT: SoftLimitConfig = {
  maxTurnsPerCheckpoint: 25,
  maxUsdPerCheckpoint: 0.5,
};

export const UsageMeterSnapshotSchema = z.object({
  turn: z.number().int().min(0),
  elapsedMs: z.number().min(0),
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  cachedInputTokens: z.number().int().min(0),
  contextWindowTokens: z.number().int().min(0),
  estimatedCostUsd: z.number().nullable(),
  billingLabel: z.string(),
  softLimit: SoftLimitConfigSchema,
});
export type UsageMeterSnapshot = z.infer<typeof UsageMeterSnapshotSchema>;

export const StartRunRequestSchema = z.object({
  chatId: z.string().min(1),
  prompt: z.string(),
  attachments: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        mediaType: z.string().min(1),
      }),
    )
    .optional(),
  workspaceRoot: z.string().optional(),
  modelId: z.string().min(1),
  providerId: ProviderIdSchema,
  endpointId: z.string().optional(),
  harnessMode: HarnessModeSchema.optional(),
  softLimit: SoftLimitConfigSchema.partial().optional(),
  priorMessages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string(),
      }),
    )
    .optional(),
});
export type StartRunRequest = z.infer<typeof StartRunRequestSchema>;

export const SteerRunRequestSchema = z.object({
  runId: z.string().min(1),
  note: z.string().min(1),
});
export type SteerRunRequest = z.infer<typeof SteerRunRequestSchema>;

export const AbortRunRequestSchema = z.object({
  runId: z.string().min(1),
});
export type AbortRunRequest = z.infer<typeof AbortRunRequestSchema>;

export const ResolveApprovalRequestSchema = z.object({
  runId: z.string().min(1),
  approvalId: z.string().min(1),
  approved: z.boolean(),
});
export type ResolveApprovalRequest = z.infer<typeof ResolveApprovalRequestSchema>;

export const ResolveCheckpointRequestSchema = z.object({
  runId: z.string().min(1),
  checkpointId: z.string().min(1),
  action: z.enum(["continue", "stop"]),
});
export type ResolveCheckpointRequest = z.infer<typeof ResolveCheckpointRequestSchema>;

export type EngineEvent =
  | {
      type: "run:started";
      runId: string;
      chatId: string;
      harnessMode: HarnessMode;
      timestamp: string;
    }
  | {
      type: "turn:meter";
      runId: string;
      chatId: string;
      meter: UsageMeterSnapshot;
    }
  | {
      type: "text:delta";
      runId: string;
      chatId: string;
      delta: string;
    }
  | {
      type: "reasoning:delta";
      runId: string;
      chatId: string;
      delta: string;
    }
  | {
      type: "tool:started";
      runId: string;
      chatId: string;
      toolCallId: string;
      toolName: string;
      summary: string;
      input: unknown;
    }
  | {
      type: "tool:output";
      runId: string;
      chatId: string;
      toolCallId: string;
      toolName: string;
      output: unknown;
      isError?: boolean;
    }
  | {
      type: "approval:requested";
      runId: string;
      chatId: string;
      approvalId: string;
      title: string;
      reason: string;
      commandPreview: string;
      riskLevel: "medium" | "high";
    }
  | {
      type: "checkpoint:soft-limit";
      runId: string;
      chatId: string;
      checkpointId: string;
      reason: "turns" | "cost";
      meter: UsageMeterSnapshot;
    }
  | {
      type: "run:steered";
      runId: string;
      chatId: string;
      note: string;
    }
  | {
      type: "run:completed";
      runId: string;
      chatId: string;
      finalText: string;
      meter: UsageMeterSnapshot;
    }
  | {
      type: "run:aborted";
      runId: string;
      chatId: string;
      meter: UsageMeterSnapshot;
    }
  | {
      type: "run:failed";
      runId: string;
      chatId: string;
      error: string;
      meter: UsageMeterSnapshot;
    };

export type EngineRunStatus =
  | "running"
  | "waiting-approval"
  | "waiting-checkpoint"
  | "completed"
  | "aborted"
  | "failed";

export interface EngineToolStepSnapshot {
  toolCallId: string;
  toolName: string;
  summary: string;
  input: unknown;
  output?: unknown;
  isError?: boolean;
  status: "running" | "complete" | "error";
}

export interface PendingApprovalSnapshot {
  approvalId: string;
  title: string;
  reason: string;
  commandPreview: string;
  riskLevel: "medium" | "high";
}

export interface PendingCheckpointSnapshot {
  checkpointId: string;
  reason: "turns" | "cost";
  meter: UsageMeterSnapshot;
}

export interface RunStateSnapshot {
  runId: string;
  chatId: string;
  status: EngineRunStatus;
  harnessMode: HarnessMode;
  startedAt: string;
  prompt: string;
  attachments?: Array<{ id: string; name: string; mediaType: string }>;
  meter: UsageMeterSnapshot;
  text: string;
  reasoning: string;
  toolSteps: EngineToolStepSnapshot[];
  steeringNotes: string[];
  pendingApproval: PendingApprovalSnapshot | null;
  pendingCheckpoint: PendingCheckpointSnapshot | null;
  error?: string;
}

export interface ActiveRunSummary {
  runId: string;
  chatId: string;
  status: EngineRunStatus;
  meter: UsageMeterSnapshot;
}
