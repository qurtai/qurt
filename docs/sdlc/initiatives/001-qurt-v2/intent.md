# Intent: Qurt v2 — "A Nice Desktop Harness"

- **ID:** `001-qurt-v2`
- **Status:** `approved`
- **Owner:** Yelaman Abdullin
- **Created:** `2026-12-08`

## Problem & Context

The AI agent landscape shifted dramatically over the last year:
- Minimalist, model-respecting harnesses like **Microsoft FreeHand** (*shell + self-managed context + live usage meter + ~200-word runtime prompt*) and **PRO-LONG** (*external append-only interaction log searched programmatically with code*) showed higher long-horizon capability at significantly lower cost than rigid tool-heavy harnesses.
- Most modern harnesses remain **CLI-first and developer-centric**, leaving broader desktop users without an intuitive, safe, visual coworking experience.
- Users increasingly rely on **AI subscriptions** (ChatGPT, Claude, Gemini) and **local models** (Ollama, LM Studio) rather than only managing pay-as-you-go API keys, and major providers now include native web search out of the box.

`qurt` v0.1 established a clean Electron + React + TypeScript foundation, but its agent loop runs inside the React renderer (`useQurtChat`), aborts on chat switch, caps runs at 20 steps / 60s commands, and wraps everything in a traditional chat-box UI.

## Desired User Outcomes

Position Qurt v2 as **a nice desktop harness**:
1. **Intuitive AI-Generated Workspace UIs ("Desks"):** Users open a Space backed by a real local folder. Instead of only staring at a vertical chat stream, Qurt can compose and update a calm, tailored desktop UI for that Space (`.qurt/desk.json`) using a cohesive **Qurt Design System**—starting with declarative blocks (Docs, Tables, Boards, Summary Cards, File Previews, Action Buttons) and evolving later to multi-view tabs and sandboxed custom widgets.
2. **Bidirectional Human–Agent Coworking:** Humans edit items or click Desk actions directly (writing real workspace files or triggering Qurt), while agent work updates the Desk live.
3. **Effortless Safety via Shadow Git:** Every Space is protected by an invisible Shadow Git history (never colliding with a user's own `.git`). Users see plain-English **Undo, History, and Changes to Review**—never git jargon—with optional Draft Worktree previews in later phases.
4. **Progressive Disclosure ("Under the Hood"):** Non-technical users enjoy a calm Desk, plain-English progress, and clear Risk Cards; power users can toggle *Under the Hood* (`Ctrl/Cmd+I`) to inspect the live FreeHand shell, self-managed context file, PRO-LONG interaction log, and real-time cost/time meter.
5. **Modern Provider Freedom:** Support **official Sign in with ChatGPT** (OAuth 2.0 / OIDC + PKCE), **first-class Local Models** (Ollama / LM Studio / OpenAI-compatible), and **BYOK API Keys / Gateways**, using provider-native web search first with local fallback.

## Constraints & Guardrails

- **Process & Secret Isolation:** The agent runtime moves out of `src/renderer/` into an isolated Electron main/utility process. API keys and OAuth tokens stay encrypted (`safeStorage`) in main/runtime process and never cross into renderer memory.
- **Strict Provider Policy Compliance:** Use OpenAI's official "Sign in with ChatGPT" OAuth flow (`auth.openai.com`, `dynamic_agent_client`). Never harvest or spoof consumer OAuth tokens for Anthropic (Claude Pro/Max) or Google (Gemini Pro/Ultra); keep those strictly on official API keys / cloud gateways (with optional ACP adapters considered in a later phase).
- **Real Local Files First:** User data stays in real workspace files on disk—never locked inside a proprietary cloud or opaque database.
- **Start Easy → Grow:** Deliver Stage 1 declarative Desk views cleanly before attempting sandboxed arbitrary-code custom widgets.

## Non-Goals (for v2.0 Core)

- Building a cloud-hosted SaaS backend or mandatory Qurt user accounts.
- Harvesting or bypassing consumer subscription auth for providers that prohibit third-party OAuth reuse.
- Building an unbounded freeform HTML/React code generator before the declarative Design System Desk (Stage 1) is rock-solid.
- Multi-user real-time cloud collaboration (v2 focuses on single-user local human + AI coworking).

## Phased Roadmap Overview

- **Phase 0:** AI-Native SDLC Foundation (this repository setup: `AGENTS.md`, `docs/sdlc/`, `.agents/skills/`, working ESLint, boundary checks, Husky hooks, CI).
- **Phase 1:** The Qurt Engine (Main/UtilityProcess FreeHand + PRO-LONG runtime) & 2026 Auth Hub (Sign in with ChatGPT, Ollama/Local, BYOK, native provider search, initial harness evals).
- **Phase 2:** Shadow Git Safety Layer + Stage 1 Living Desk (`.qurt/desk.json`, ~6–8 Qurt Design System blocks, calm Spaces layout, Coworker Panel, Risk Cards, *Under the Hood* drawer).
- **Phase 3:** Stage 2 Multi-View Desks, Shadow Git Draft Worktrees, and upgraded docked Shared Browser Stage with human handover.
- **Phase 4:** Stage 3 Sandboxed Custom Widgets, reusable Space Playbooks, background multi-Space notifications, and optional ACP bridge.
- **Phase 5:** Harness eval regression suite, onboarding polish, signed Windows & macOS installers, and v2.0 launch.
