# Spec: Phase 1 — The Qurt Engine & 2026 Auth Hub

- **Intent:** [intent.md](./intent.md)
- **Status:** `approved`
- **Relevant Skills Loaded:** `qurt-architecture`, `qurt-harness-design`, `qurt-testing-evals`, `qurt-user-copy`

---

## Overview

Phase 1 moves Qurt's agent runtime and model provider layer out of the React renderer (`useQurtChat.ts` / `ai-service.ts`) into a clean, isolated **main-process engine** (`src/main/engine/`) paired with an encrypted **2026 Auth & Model Hub** (`src/main/auth/`).

The engine synthesizes:
- **Microsoft FreeHand:** Minimal ~200-word runtime prompt, workspace-scoped shell (`exec`) with model-chosen timeouts, self-managed working context file (`context.md`), and a live usage meter injected every turn.
- **PRO-LONG:** Append-only external interaction log (`transcript.jsonl`) searched programmatically with code instead of lossy auto-compaction.
- **Adaptive Harness Modes:** Pure `freehand` mode for frontier models; optional `guided` helper mode for smaller or local models.
- **2026 Auth & Native Search:** Official OpenAI **"Sign in with ChatGPT"** (OAuth 2.0 / OIDC + PKCE), first-class **Local Models** (Ollama / LM Studio / OpenAI-compatible), and encrypted **BYOK API Keys / Gateways**, preferring provider-native web search (`openai.tools.webSearch`, `anthropic.tools.webSearch_20250305`, `google.tools.googleSearch`, `xai.tools.webSearch`) with automatic local search fallback.

At the end of Phase 1, the existing desktop Chat & Settings UI connects to this engine via a typed, event-sourced IPC bridge (`AgentEventBus`), enabling immediate real-app dogfooding ahead of Phase 2's Living Desk and Shadow Git redesign.

---

## Architecture & Process Boundaries

```mermaid
flowchart TB
  subgraph Renderer["Renderer Process (src/renderer/)"]
    ChatUI["ChatPage + useEngineRun\n(Survives Chat Switch)"]
    SettingsUI["Settings: ChatGPT OAuth,\nLocal Models, BYOK, Soft Limits"]
    Store["Zustand Run & Auth Stores\n(Status Metadata Only - Zero Secrets)"]
  end

  subgraph Preload["Preload Bridge (src/preload/)"]
    EngineApi["engine.api.ts\n(start/steer/approve/abort/subscribe)"]
    AuthApi["auth.api.ts\n(status/saveKey/chatgptSignIn/localDiscover)"]
  end

  subgraph Main["Main Process (src/main/)"]
    EventBus["AgentEventBus (IPC Fan-Out)"]
    Manager["EngineManager\n(Multi-Run Registry & Replay Buffer)"]
    Loop["FreeHandLoop + ProLongLog + UsageMeter"]
    Gate["PolicyGate + Scoped ShellRunner"]
    AuthHub["Auth Hub: SecretVault (safeStorage),\nChatGptOAuthService, LocalDiscovery,\nProviderRegistry (Native Search First)"]
  end

  Renderer <--> Preload
  Preload <--> EventBus
  EventBus <--> Manager
  Manager --> Loop
  Loop --> Gate
  Loop --> AuthHub
  Preload <--> AuthHub
```

### Layer Responsibilities

- **Main Process (`src/main/`):**
  - `src/main/auth/secretVault.ts` — Encrypts/decrypts provider API keys and OAuth tokens via Electron `safeStorage`; runs one-time migration wiping legacy plaintext `apiKeys` from `electron-store`.
  - `src/main/auth/chatgptOAuth.ts` — Official OpenAI OIDC discovery (`https://auth.openai.com/.well-known/openid-configuration`), `dynamic_agent_client` bootstrap registration, PKCE `S256` + `state` CSRF, ephemeral `127.0.0.1` loopback callback, and automatic refresh-token rotation.
  - `src/main/auth/localDiscovery.ts` — Discovers models from Ollama (`/api/tags`), LM Studio (`/v1/models`), and custom OpenAI-compatible base URLs.
  - `src/main/auth/providerRegistry.ts` — Main-process model & native-tool factory supporting OpenAI Responses API (ChatGPT subscription bearer token OR API key), Anthropic, Google, xAI, Moonshot, OpenRouter, and Local OpenAI-compatible servers.
  - `src/main/engine/engineManager.ts` — Manages concurrent runs keyed by `chatId` / `runId`, buffers events so switching chats and returning restores live state seamlessly, handles mid-flight steering, soft checkpoints, approvals, and cancellation.
  - `src/main/engine/freeHandLoop.ts` — Core turn loop assembling the ~200-word runtime prompt + `context.md` + `UsageMeter` header, calling Vercel AI SDK `streamText` with `exec` (and guided helpers when enabled) + native search tools.
  - `src/main/engine/proLongLog.ts` — Lossless append-only JSONL writer + programmatic search utility for `.qurt/runs/<runId>/transcript.jsonl`.
  - `src/main/engine/policyGate.ts` — Evaluates shell commands & paths against workspace boundaries and destructive command patterns, returning `allow`, `ask` (Risk Card), or `deny`.
  - `src/main/engine/shellRunner.ts` — Workspace-scoped shell executor supporting model-chosen timeouts (up to a hard ceiling, e.g. 10 min), streaming stdout/stderr chunks, `AbortSignal`, output caps, and scrubbed child environment variables (no provider keys leaked to child processes).
  - `src/main/ipc/engine.ipc.ts` & `src/main/ipc/auth.ipc.ts` — Typed IPC handlers and `AgentEventBus` sender.
- **Preload Bridge (`src/preload/`):**
  - `src/preload/api/engine.api.ts` & `src/preload/api/auth.api.ts` — Thin `contextBridge` wrappers exposing typed methods and `onEngineEvent(cb)` unsubscribe handle.
- **Shared Contracts (`src/shared/`):**
  - `src/shared/ipc/channels.ts` — Add `ENGINE_*` and `AUTH_*` channel constants.
  - `src/shared/engine/types.ts` — Pure TypeScript + Zod contracts for runs, events, approvals, soft checkpoints, meter snapshots, steering, and harness profiles.
  - `src/shared/auth/types.ts` — Pure TypeScript + Zod contracts for provider connection status, ChatGPT OAuth session metadata, local endpoints, and model catalog entries (never containing secret values).
- **Renderer UI (`src/renderer/`):**
  - `src/renderer/stores/useEngineStore.ts` & `src/renderer/stores/useAuthStore.ts` — Subscribe to `AgentEventBus` and auth status without holding API keys.
  - `src/renderer/shared/hooks/useQurtChat.ts` — Rewired to call `window.qurt.engine.*` instead of `ToolLoopAgent`/`DirectChatTransport`; removing the unmount `stop()` call in `ChatPage.tsx` so runs survive chat switching.
  - `src/renderer/features/settings/` — Updated Providers settings supporting **Sign in with ChatGPT**, **Local Models (Ollama / LM Studio / Custom)**, **BYOK API Keys** (write-only masked status), and **Soft Checkpoint defaults**.
  - `src/renderer/features/chat/` — Live **Usage Meter** badge, **Mid-Flight Steer** input behavior while running, and **Soft Checkpoint** continue/stop banner.

---

## Data Models, Schemas & IPC Contracts

### 1. New IPC Channels (`src/shared/ipc/channels.ts`)

```ts
// Engine runtime (renderer -> main invoke, main -> renderer push)
ENGINE_START_RUN: "engine:start-run",
ENGINE_STEER_RUN: "engine:steer-run",
ENGINE_ABORT_RUN: "engine:abort-run",
ENGINE_RESOLVE_APPROVAL: "engine:resolve-approval",
ENGINE_RESOLVE_CHECKPOINT: "engine:resolve-checkpoint",
ENGINE_GET_RUN_STATE: "engine:get-run-state",
ENGINE_LIST_ACTIVE_RUNS: "engine:list-active-runs",
ENGINE_EVENT: "engine:event",

// Auth & model hub (never returns raw secrets to renderer)
AUTH_GET_STATUS: "auth:get-status",
AUTH_SAVE_API_KEY: "auth:save-api-key",
AUTH_DELETE_API_KEY: "auth:delete-api-key",
AUTH_CHATGPT_SIGN_IN: "auth:chatgpt-sign-in",
AUTH_CHATGPT_SIGN_OUT: "auth:chatgpt-sign-out",
AUTH_LOCAL_LIST_ENDPOINTS: "auth:local-list-endpoints",
AUTH_LOCAL_SAVE_ENDPOINT: "auth:local-save-endpoint",
AUTH_LOCAL_DELETE_ENDPOINT: "auth:local-delete-endpoint",
AUTH_LOCAL_DISCOVER_MODELS: "auth:local-discover-models",
AUTH_LIST_AVAILABLE_MODELS: "auth:list-available-models",
```

> Legacy `get-api-key` and `get-all-api-keys` IPC handlers are deprecated and removed once `useQurtChat` and Settings switch to `AUTH_*` and `ENGINE_*` in Phase 1.

### 2. Engine Run & Event Contracts (`src/shared/engine/types.ts`)

```ts
export type HarnessMode = "freehand" | "guided";
export type BillingKind = "api-key" | "subscription" | "local";

export interface SoftLimitConfig {
  maxTurnsPerCheckpoint: number; // default: 25
  maxUsdPerCheckpoint?: number;  // default: 0.50 (ignored for subscription/local)
}

export interface UsageMeterSnapshot {
  turn: number;
  elapsedMs: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  contextWindowTokens: number;
  estimatedCostUsd: number | null; // null for subscription/local
  billingLabel: string;            // e.g. "$0.042", "ChatGPT Plan", "Local"
  softLimit: SoftLimitConfig;
}

export interface StartRunRequest {
  chatId: string;
  prompt: string;
  attachments?: Array<{ id: string; name: string; mediaType: string }>;
  workspaceRoot?: string;
  modelId: string;
  providerId: string;
  harnessMode?: HarnessMode;
  softLimit?: Partial<SoftLimitConfig>;
  priorMessages?: Array<{ role: "user" | "assistant"; text: string }>;
}

export type EngineEvent =
  | { type: "run:started"; runId: string; chatId: string; harnessMode: HarnessMode; timestamp: string }
  | { type: "turn:meter"; runId: string; chatId: string; meter: UsageMeterSnapshot }
  | { type: "text:delta"; runId: string; chatId: string; delta: string }
  | { type: "reasoning:delta"; runId: string; chatId: string; delta: string }
  | { type: "tool:started"; runId: string; chatId: string; toolCallId: string; toolName: string; summary: string; input: unknown }
  | { type: "tool:output"; runId: string; chatId: string; toolCallId: string; toolName: string; output: unknown; isError?: boolean }
  | { type: "approval:requested"; runId: string; chatId: string; approvalId: string; title: string; reason: string; commandPreview: string; riskLevel: "medium" | "high" }
  | { type: "checkpoint:soft-limit"; runId: string; chatId: string; checkpointId: string; reason: "turns" | "cost"; meter: UsageMeterSnapshot }
  | { type: "run:steered"; runId: string; chatId: string; note: string }
  | { type: "run:completed"; runId: string; chatId: string; finalText: string; meter: UsageMeterSnapshot }
  | { type: "run:aborted"; runId: string; chatId: string; meter: UsageMeterSnapshot }
  | { type: "run:failed"; runId: string; chatId: string; error: string; meter: UsageMeterSnapshot };
```

### 3. Auth Hub Contracts (`src/shared/auth/types.ts`)

```ts
export type ProviderId =
  | "openai-chatgpt"
  | "openai"
  | "anthropic"
  | "google"
  | "xai"
  | "moonshotai"
  | "openrouter"
  | "local";

export interface LocalEndpointConfig {
  id: string;
  name: string;         // e.g. "Ollama", "LM Studio", "Custom"
  kind: "ollama" | "lmstudio" | "openai-compatible";
  baseUrl: string;      // e.g. "http://127.0.0.1:11434/v1"
  hasApiKey: boolean;   // optional bearer key stored in SecretVault
  enabled: boolean;
}

export interface AuthStatusSnapshot {
  encryptionAvailable: boolean;
  chatgpt: {
    signedIn: boolean;
    accountEmail?: string;
    planLabel?: string;
    expiresAt?: string;
  };
  apiKeyProviders: Record<
    "openai" | "anthropic" | "google" | "xai" | "moonshotai" | "openrouter",
    { configured: boolean; keyHint?: string } // e.g. "...4f9a" last 4 chars only
  >;
  localEndpoints: LocalEndpointConfig[];
}
```

### 4. Workspace Run Layout & PRO-LONG Transcript Schema

When `workspaceRoot` is set, run state lives at `<workspaceRoot>/.qurt/runs/<runId>/` (and falls back to `{userData}/runs/<runId>/` when no workspace folder is attached):
- `context.md` — Model-managed working memory (created empty with a 3-line header; read and updated directly by the model).
- `transcript.jsonl` — Lossless append-only JSONL log:
  ```json
  {"seq":1,"ts":"2026-12-09T00:00:01Z","turn":1,"kind":"user","content":"Analyze Q3 invoices"}
  {"seq":2,"ts":"2026-12-09T00:00:04Z","turn":1,"kind":"tool_call","tool":"exec","input":{"command":"ls -la","timeoutSec":30}}
  {"seq":3,"ts":"2026-12-09T00:00:04Z","turn":1,"kind":"tool_result","tool":"exec","exitCode":0,"stdout":"...","truncated":false}
  ```
- `meta.json` — Run metadata (`runId`, `chatId`, `providerId`, `modelId`, `harnessMode`, `startedAt`, `status`, `meter`).

---

## FreeHand + PRO-LONG Runtime Details

### 1. Minimal Runtime Prompt (~200 words)
Injected as the system prompt in `freehand` mode—strictly describing the environment, zero prescriptive workflow chains:
- Current date, OS/shell flavor (`powershell.exe` on Windows, `/bin/sh` or `$SHELL` on macOS/Linux), and `workspaceRoot`.
- Location of self-managed working memory (`<runDir>/context.md`)—the model may read/edit it to keep active facts concise.
- Location of the full append-only history log (`<runDir>/transcript.jsonl`)—for long tasks, query it programmatically with shell/scripts rather than guessing earlier outputs.
- Explanation of the live `[meter: ...]` header injected on each turn (turn number, elapsed time, context occupancy, cost/plan, next soft checkpoint).
- Core safety boundary: stay inside `workspaceRoot`; risky or out-of-workspace operations require user approval.

### 2. Tool Surface by Harness Mode
- **`freehand` mode (default for frontier models):**
  - `exec({ command: string, timeoutSec?: number, cwd?: string })` — Runs inside `workspaceRoot`, model chooses `timeoutSec` (default 60s, max 600s), streams output, passes through `PolicyGate`.
  - Native provider web search automatically attached when supported (`openai.tools.webSearch`, `anthropic.tools.webSearch_20250305`, `google.tools.googleSearch`, `xai.tools.webSearch`); otherwise `web_search` + `web_fetch` fallback tool.
- **`guided` mode (auto-suggested for local / smaller models, toggleable):**
  - Same `exec` + search, plus lightweight structured helpers (`read_file`, `write_file`, `search_transcript`) so smaller models don't trip on shell quoting or JSONL parsing.

### 3. OpenAI "Sign in with ChatGPT" (SIWC) Flow
1. Fetch OIDC discovery metadata from `https://auth.openai.com/.well-known/openid-configuration` (cached in memory).
2. Load stored dynamic `client_id` from `SecretVault`; on first sign-in use `dynamic_agent_client` bootstrap flow per OpenAI's open-source/local desktop path.
3. Generate cryptographic `state` (32 bytes hex) and PKCE `code_verifier` / `code_challenge` (`S256`).
4. Start an ephemeral HTTP server bound strictly to `127.0.0.1` on an OS-assigned port (`0`), callback path `/auth/callback`, with a 5-minute timeout.
5. Open the authorization URL in the user's default system browser via `shell.openExternal` requesting `openid profile email offline_access resource.invoke chatgpt.tokens.use.direct` with `resource=https://api.openai.com/v1`.
6. Verify returned `state`, exchange `code` + `code_verifier` at `token_endpoint`, store `{ accessToken, refreshToken, expiresAt, clientId, accountEmail }` encrypted in `SecretVault`, close the loopback server immediately, and show a clean "You can close this tab and return to Qurt" HTML response.
7. Before every OpenAI Responses API call, transparently refresh the access token if within 60s of expiry; on refresh failure, emit a clear sign-in-expired state to the UI.

### 4. Native Search First Matrix

| Provider | SDK Model Call | Native Search Tool | Fallback |
| :--- | :--- | :--- | :--- |
| `openai-chatgpt` (OAuth) | `createOpenAI({ apiKey: accessToken }).responses(modelId)` | `openai.tools.webSearch()` | — |
| `openai` (API Key) | `createOpenAI({ apiKey }).responses(modelId)` | `openai.tools.webSearch()` | — |
| `anthropic` | `createAnthropic({ apiKey })(modelId)` | `anthropic.tools.webSearch_20250305()` | — |
| `google` | `createGoogleGenerativeAI({ apiKey })(modelId)` | `google.tools.googleSearch()` | — |
| `xai` | `createXai({ apiKey }).responses(modelId)` | `xai.tools.webSearch()` | — |
| `moonshotai` / `openrouter` / `local` | OpenAI-compatible `.chat(modelId)` | *(none)* | Qurt local `web_search` + `web_fetch` |

---

## UX States & Interaction Flow

1. **Auth & Providers Settings:**
   - **Sign in with ChatGPT:** Prominent "Sign in with ChatGPT" button; once connected, shows account email + "Connected via ChatGPT Plan" + "Sign out".
   - **Local Models:** Quick presets for **Ollama** (`http://127.0.0.1:11434/v1`) and **LM Studio** (`http://127.0.0.1:1234/v1`) with one-click "Detect Local Models", plus custom OpenAI-compatible endpoint form.
   - **BYOK API Keys:** Write-only inputs showing `"Configured (...4f9a)"` and a Clear button—never displaying raw stored keys back from disk. Transparent calm note explaining why Anthropic/Google use API keys rather than consumer web sign-in.
   - **Soft Checkpoint Settings:** Simple inputs for *"Pause and check in after N turns"* (default `25`) and *"or $X estimated spend"* (default `$0.50`, applies to pay-as-you-go API keys).
2. **Active & Background Runs:**
   - Submitting a prompt starts a run in `EngineManager`; switching chats does **not** abort it.
   - Returning to a chat with an active run immediately hydrates live streamed output and meter state from `ENGINE_GET_RUN_STATE`.
   - Active chats show a subtle running indicator in the sidebar.
3. **Mid-Flight Steering:**
   - While a run is active, the prompt input remains enabled as **"Steer Qurt..."**—submitting injects a steering message (`ENGINE_STEER_RUN`) at the next turn boundary without killing in-progress work, while the Stop button remains one click away.
4. **Soft Checkpoint & Risk Approval Cards:**
   - On soft limit: calm banner *"Qurt has completed 25 turns ($0.48 spent). Keep going?"* with **Continue (+25 turns)** and **Stop here**.
   - On policy boundary: plain-English Risk Card explaining *what* Qurt wants to run and *why* it needs confirmation (**Allow once** / **Reject**).
5. **Error Recovery:**
   - Local model server unreachable → calm message *"Couldn't reach Ollama at 127.0.0.1:11434 — check that it's running."*
   - Expired ChatGPT OAuth session → clear *"Your ChatGPT session expired — sign in again"* prompt.

---

## Safety & Security Invariants

1. **Encrypted Credential Storage:** All API keys and OAuth tokens stored via Electron `safeStorage.encryptString()`. One-time startup migration moves existing plaintext `apiKeys` from `electron-store` into `SecretVault` and deletes the plaintext field. If `safeStorage.isEncryptionAvailable()` is `false`, block unencrypted persistence by default and surface a clear warning in Settings.
2. **Zero Secret Leakage to Renderer or Child Shells:**
   - No `AUTH_*` or `ENGINE_*` IPC payload ever returns raw keys/tokens.
   - `ShellRunner` strips `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `XAI_API_KEY`, `OPENROUTER_API_KEY`, and any Qurt auth tokens from spawned child process environments.
   - `ProLongLog` never logs credentials or auth headers.
3. **Workspace Containment & Policy Gate:**
   - All `cwd` / path arguments are canonicalized (`realpath` / `resolve`) and verified to sit within `workspaceRoot`.
   - Denylisted destructive commands (`rm -rf`, `sudo`, disk wipe, credential reads) remain blocked or gated behind explicit Risk Card approval.
4. **OAuth Loopback Hardening:**
   - Binds strictly to `127.0.0.1` (never `0.0.0.0`), validates `state` with constant-time comparison, enforces PKCE `S256`, and closes the HTTP listener immediately after first valid callback or timeout.

---

## Test & Eval Strategy

### 1. Co-located Unit & Adversarial Tests (`// @vitest-environment node`)
- `src/main/auth/secretVault.test.ts` — Encrypt/decrypt round-trip, legacy plaintext migration & wipe, key-hint masking (`...4f9a`), unavailable `safeStorage` behavior.
- `src/main/auth/chatgptOAuth.test.ts` — End-to-end OAuth loopback flow against a local mock OIDC/token HTTP server, PKCE verification, `state` mismatch rejection, expired token refresh & failure handling.
- `src/main/auth/localDiscovery.test.ts` — Ollama & OpenAI-compatible model discovery, unreachable server handling, malformed JSON handling.
- `src/main/auth/providerRegistry.test.ts` — Correct SDK model & native search tool wiring per provider, fallback search for local/custom models.
- `src/main/engine/proLongLog.test.ts` — Append-only JSONL writes, programmatic search across 100+ entries, corrupt line resilience.
- `src/main/engine/policyGate.test.ts` — Workspace path escape attempts (`../`, symlinks), destructive command blocking, safe command allowlist.
- `src/main/engine/shellRunner.test.ts` — Model-chosen timeout enforcement, `AbortSignal` cancellation, output byte truncation, secret env var scrubbing.
- `src/main/engine/freeHandLoop.test.ts` & `engineManager.test.ts` — Meter injection, self-managed `context.md`, soft checkpoint pause/resume, mid-flight steering injection, concurrent runs surviving chat switch.

### 2. Deterministic Offline Harness Eval Suite
- `src/main/engine/evals/harness.eval.test.ts` (runnable standalone via `npm run eval:harness` AND included in `npm run verify`):
  1. **Long-Horizon PRO-LONG Recall:** 30-turn scripted scenario where a token recorded on turn 2 is retrieved on turn 28 by executing code against `transcript.jsonl`—without keeping all 30 raw turns in active prompt context.
  2. **Soft Checkpoint Pause & Resume:** Verifies run pauses cleanly at configured turn/cost threshold and completes accurately after user approves continuation.
  3. **Mid-Flight Steering:** Injects a corrective steering note mid-run and verifies the next turn adapts its workspace output.
  4. **Boundary Gate Safety:** Attempts an out-of-workspace read/destructive command, pauses with Risk Card, rejects cleanly on user denial, and proceeds only on approval.
  5. **Background Run Continuity:** Simulates subscriber disconnect + reconnect (chat switch) and verifies zero lost events and consistent final state.

### 3. Renderer UI Tests (`happy-dom` + `@testing-library/react`)
- Settings Providers UI (ChatGPT sign-in state, local endpoint detection, masked BYOK key entry—verifying raw keys are never queried).
- Chat Soft Checkpoint banner, Mid-Flight Steer submission, and live Usage Meter pill.

---

## Acceptance Criteria

- [ ] Agent loop runs entirely in `src/main/engine/`; switching chats in the UI never aborts an active run and returning restores live state.
- [ ] `FreeHandLoop` uses a ~200-word runtime prompt, workspace-scoped `exec` with model-chosen timeouts, self-managed `context.md`, append-only `transcript.jsonl`, and live per-turn usage meter.
- [ ] Soft checkpoint pauses long runs cleanly (configurable turns / USD spend) and resumes on user confirmation; mid-flight steering injects user guidance at the next turn boundary.
- [ ] **Sign in with ChatGPT** (OAuth 2.0 + PKCE), **Local Models** (Ollama / LM Studio / OpenAI-compatible), and **BYOK API Keys / Gateways** all work through `ProviderRegistry`, preferring native provider web search where available.
- [ ] All API keys and OAuth tokens are stored via `safeStorage` in the main process; legacy plaintext `electron-store` keys are migrated and wiped; zero raw secrets cross IPC into `src/renderer/`.
- [ ] Deterministic offline harness eval suite (`npm run eval:harness`) passes all 5 core scenarios with zero network calls.
- [ ] `npm run verify` (`typecheck`, `lint`, `check:boundaries`, `test`) and `npm run build` pass cleanly with zero regressions.
