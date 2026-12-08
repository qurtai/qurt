---
name: qurt-desk-design-system
description: Standards for Qurt's AI-generated workspace UIs ("Desks"), declarative .qurt/desk.json schema, Radix UI primitives, and progressive disclosure.
---

# Qurt Desk & Design System Guidelines

Consult this skill before designing or modifying Space views, Desk blocks, shared components, or layout chrome.

## 1. Core UX Philosophy: "A Nice Desktop Harness"
- Keep the outer Space frame calm, consistent, and immediately legible:
  - Collapsible **Spaces Rail** (left)
  - **Living Desk Stage** (center)
  - Collapsible **Coworker Panel** (right/bottom: plain-English activity, prompt/steering, Risk Cards)
  - Calm **Top Strip** (Space title, Shadow Git Undo/History pill, Model + Live Meter pill)
- **Progressive Disclosure:** Hide raw shell transcripts, `context.md`, and `transcript.jsonl` behind the *Under the Hood* toggle (`Ctrl/Cmd+I`) so non-technical users stay calm while power users have one-click visibility.

## 2. Generative Desk Evolution ("Start Easy → Grow")
- **Stage 1 (Current Target):** Declarative `.qurt/desk.json` validated by a strict Zod schema in `src/shared/`, rendered natively via ~6–8 cohesive Qurt Design System blocks:
  - `MarkdownDoc` (bound to `.md`)
  - `DataTable` (bound to `.csv` / `.json`)
  - `CardBoard` (Kanban/list bound to `.json` or folder)
  - `MetricCards` (KPI/status summaries)
  - `FileGallery` (PDF, image, text preview)
  - `ActionBar` (one-click Desk actions that dispatch structured tasks to Qurt)
- **Bidirectional Binding:** User edits inside a Desk block write back to the underlying workspace file; external/agent file changes refresh the Desk live without clobbering unsaved focus.
- **Graceful Validation Fallback:** If `.qurt/desk.json` is invalid, never crash the Space—show a calm fallback view and surface the structured Zod validation error back to the agent so it can self-correct.
- **Stage 2 / Stage 3 (Later):** Multi-view tabs, charts/timelines, then sandboxed custom widgets restricted to Qurt Design System tokens and a typed bridge.

## 3. UI Component & Import Conventions
- Always build new interactive controls from Radix primitives in `src/renderer/shared/components/ui/`.
- Keep reusable UI pieces in `src/renderer/shared/components/`.
- Prefer configured path aliases (`@/components/...`, `@/shared/...`, `@/stores/...`, `@/features/...`) over deep relative imports (`../../../`).
