---
name: qurt-harness-design
description: Design invariants for Qurt's built-in FreeHand + PRO-LONG agent engine, live meter, adaptive local-model support, and 2026 provider auth/search rules.
---

# Qurt Harness Design Guidelines

Consult this skill before changing the agent loop, prompts, shell runner, context/memory management, model providers, or search integrations.

## 1. Core Engine Synthesis (FreeHand + PRO-LONG)

Avoid "crutch → cage" over-engineering for frontier models:
- **Minimal Runtime Prompt (~200 words):** Describe the runtime environment—workspace path, `.qurt/desk.json` schema location, shell tool, context file, external log path, and usage meter semantics. Do **not** bloat the prompt with rigid step-by-step workflow scripts.
- **Unified Scoped Shell (`exec`):** Prefer one primary workspace-scoped shell tool where the model can write scripts and choose timeouts, paired with thin local helper shims (`qurt-desk-validate`, `qurt-ask`, `qurt-search`, and later `qurt-browser`) for native desktop interactions.
- **Self-Managed Working Context:** Persist active working memory in a plain workspace run file (`.qurt/runs/<runId>/context.md`) that the model reads/edits directly and the user can inspect in *Under the Hood*.
- **External Append-Only Interaction Log (PRO-LONG):** Append every turn, command, output, and file diff losslessly to `.qurt/runs/<runId>/transcript.jsonl`. Prefer programmatic code-driven search over `transcript.jsonl` rather than lossy auto-compaction.
- **Live Usage Meter:** Inject a compact meter every turn (turn count, elapsed wall time, token usage, estimated cost, budget ceiling) so the model self-regulates and the UI stays transparent.
- **No Arbitrary Horizon Ceilings:** Replace hardcoded step caps (like `stepCountIs(20)`) and fixed 60s shell caps with user-configured cost/time budgets and interruptible mid-flight steering.

## 2. Adaptive Support for Smaller & Local Models
- Frontier models run in pure FreeHand + PRO-LONG mode.
- Smaller, cheaper, or local models (Ollama / LM Studio / OpenAI-compatible) may optionally engage a lightweight **Guided** helper profile so they stay reliable without restricting frontier models.

## 3. Provider Auth & Policy Compliance (Strict)
- **OpenAI / ChatGPT Subscriptions:** Use OpenAI's official **"Sign in with ChatGPT"** OAuth 2.0 / OIDC + PKCE flow (`https://auth.openai.com`, `dynamic_agent_client`) via the Responses API.
- **Anthropic & Google:** Never harvest, replay, or spoof consumer web/CLI OAuth tokens for Claude Pro/Max or Gemini Pro/Ultra. Use official developer API keys / cloud gateways (or an optional future ACP bridge to user-installed official CLIs).
- **Local Models:** Treat Ollama, LM Studio, and OpenAI-compatible local servers as first-class providers with zero API key requirement.

## 4. Native Search First
- When a provider offers native web search (`openai.tools.webSearch`, `anthropic.tools.webSearch`, `google.tools.googleSearch`, `xai.tools.webSearch`), prefer it out of the box with structured citations.
- Use Qurt's local search/fetch fallback (DuckDuckGo / Exa / Brave) for local or custom models that lack native search.
