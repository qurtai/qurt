---
name: qurt-user-copy
description: Non-technical, calm, user-outcome-focused copy rules for FAQ, Updates, Risk Cards, empty states, and Shadow Git safety controls.
---

# Qurt User-Facing Copy Guidelines

Consult this skill whenever writing or editing docs in `docs/faq/`, `docs/updates/`, release notes, onboarding copy, Risk Cards, or in-app safety controls.

## Rules
- **Outcome-focused and non-technical:** Write for everyday knowledge workers, not software engineers.
- **No internal implementation details:** Never mention file paths, Zustand stores, Electron IPC, React, Zod, Vite, or internal architecture changes in user-facing copy.
- **Zero Git jargon in safety UI:**
  - Say **Save point / History / Undo / Changes to review / Preview draft / Apply changes**
  - Never say `commit`, `HEAD`, `rebase`, `stash`, `worktree`, `checkout`, or `detached`.
- **Calm, specific Risk Cards:** Explain *what* Qurt wants to do, *which* files/destination are affected, and *why*—with clear **Allow** / **Cancel** choices and no alarmist walls of text.
- **Respectful & concise:** Short sentences, plain verbs, zero marketing hype or filler.
