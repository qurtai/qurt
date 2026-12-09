# Intent: Phase 1 — The Qurt Engine & 2026 Auth Hub

- **ID:** `002-qurt-engine`
- **Parent Initiative:** `001-qurt-v2`
- **Status:** `approved`
- **Owner:** Yelaman Abdullin
- **Created:** `2026-12-09`

## Problem & Context

Today (`v0.1.x`), Qurt's agent loop and model providers live inside the React renderer (`useQurtChat` → `DirectChatTransport` → `ToolLoopAgent`):
- Switching chats immediately aborts active runs (`ChatPage.tsx`), making asynchronous or multi-minute coworking impossible.
- Runs are capped at a hard `stepCountIs(20)` ceiling and terminal commands at a rigid `60s` timeout.
- Provider API keys are stored in plaintext in `electron-store` and fetched across IPC into the renderer process.
- Users can only connect via pay-as-you-go API keys (Anthropic, OpenAI, Google, xAI, Moonshot), missing two huge 2026 realities: **existing subscriptions** (notably ChatGPT Plus/Pro/Go/Business) and **local models** (Ollama / LM Studio / OpenAI-compatible servers).
- Web search relies on custom local Exa/Brave/DDG wiring instead of preferring **provider-native web search** when available.

Before redesigning the visual surface into the Living Desk (Phase 2), we need a clean, rock-solid main-process engine (**FreeHand + PRO-LONG**) and a modern, policy-compliant **2026 Auth & Model Hub**—wired into the existing desktop UI at the end of Phase 1 so we can immediately dogfood the new harness in the real app.

## Desired User Outcomes

1. **Uninterrupted, Long-Horizon Runs:** Users can start a real multi-step workspace task, switch views/chats without killing the run, watch live progress/cost/time via a clean meter, and steer the agent mid-flight (or stop it cleanly) at any time.
2. **Soft Guardrails Instead of Abrupt Ceilings:** Instead of silently failing at 20 steps, long runs hit a configurable **soft budget/turn checkpoint** (e.g., pausing to ask *"Spent $0.50 / 25 turns so far — keep going?"*) while showing live token/cost/time usage.
3. **Minimalist, Self-Directed Agent Power (FreeHand + PRO-LONG):**
   - Frontier models run with a small ~200-word runtime prompt, a workspace-scoped shell (`exec`) with model-chosen timeouts and thin native helper bridges, a self-managed working context file (`.qurt/runs/<runId>/context.md`), and an append-only external interaction log (`.qurt/runs/<runId>/transcript.jsonl`) searched programmatically with code instead of lossy compaction.
   - Smaller/local models can use an optional lightweight **Guided** helper mode so they remain reliable without constraining frontier models.
4. **Modern Model Access & Native Search:**
   - **Sign in with ChatGPT** (official OpenAI OAuth 2.0 / OIDC + PKCE) lets users use their existing ChatGPT Plus/Pro/Go/Business plan without juggling API keys.
   - **Local Models** (Ollama, LM Studio, or any OpenAI-compatible base URL) work out of the box with zero API keys.
   - **BYOK API Keys & Gateways** (Anthropic, OpenAI, Google, xAI, Moonshot, OpenRouter) remain supported, now migrated to encrypted main-process storage.
   - **Native Provider Web Search First:** OpenAI, Anthropic, Google, and xAI use native web search when available; local/custom models automatically fall back to Qurt's local search/fetch bridge.
5. **Immediate Real-App Dogfooding:** By the end of Phase 1, the existing desktop chat/settings UI connects cleanly to the new main-process engine over typed event-sourced IPC (`AgentEventBus`), proving everything end-to-end before Phase 2 builds the Living Desk and Shadow Git UI.

## Constraints & Guardrails

- **Main-Process Runtime First, Extractable Later:** Implement the engine as a clean main-process service behind strict message-passing interfaces (`AgentEventBus`) so we avoid premature Electron Forge `UtilityProcess` bundling friction in Phase 1 while keeping future extraction to `UtilityProcess` straightforward.
- **Zero Secret Leakage to Renderer:** Migrate API keys and OAuth tokens to Electron `safeStorage` in the main process. No new v2 IPC channel may return raw API keys or OAuth tokens to `src/renderer/` (expose only connection status, account label, and available models).
- **Strict Provider ToS Compliance:** Use OpenAI's official "Sign in with ChatGPT" OAuth flow (`auth.openai.com`, `dynamic_agent_client`) via the Responses API. Never harvest or spoof consumer OAuth tokens for Anthropic (Claude Pro/Max) or Google (Gemini Pro/Ultra).
- **Workspace Containment & Policy Gates:** Shell execution remains strictly scoped to the selected workspace root with command/boundary policy gates that pause and request user approval on risky actions.
- **Deterministic Offline Evals:** Ship a fast, deterministic offline harness eval suite (mocked model + scripted workspace scenarios) that runs cleanly in CI without live API keys or network access.

## Non-Goals (Deferred to Phases 2–4)

- Redesigning the UI into Spaces, the Living Desk (`.qurt/desk.json`), or *Under the Hood* drawer (Phase 2).
- Replacing `rdiff-backup` with the Shadow Git safety service and visual diff/history UI (Phase 2).
- Upgrading `browserController.ts` into a docked `WebContentsView` with human handover (Phase 3).
- Stage 3 custom React widgets, Space Playbooks, or optional ACP (`claude-agent-acp` / `gemini-cli` / `codex-acp`) adapters (Phase 4).

## Open Questions

- [ ] **OpenAI OAuth Client Registration Details:** Confirm the exact `dynamic_agent_client` / localhost redirect URI parameters used by OpenAI's open-source local desktop "Sign in with ChatGPT" flow during Stage 2 (`spec.md`) research.
- [ ] **Legacy Plaintext Key Migration:** On first launch after upgrading from v0.1, migrate existing `electron-store` `apiKeys` into `safeStorage` and wipe the plaintext keys automatically, with a safe fallback notice if OS keychain encryption (`safeStorage.isEncryptionAvailable()`) is unavailable.
- [ ] **Default Soft Checkpoint Thresholds:** Pick sensible out-of-the-box defaults for the soft checkpoint pause (e.g., `25 turns` or `$0.50` estimated spend, configurable in Settings; turn-only checkpoint for subscription/local models where dollar cost is $0).
