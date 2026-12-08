# AGENTS.md

This is the canonical operating guide for all AI coding agents and contributors working on `qurt`.

## Project Overview

`qurt` is **a nice desktop harness** — an AI coworker and assistant built for provider freedom and effortless desktop coworking:

- **Underlying Engine (v2 direction):** Minimalist, model-respecting main/utility-process harness combining **FreeHand** (small runtime prompt, workspace-scoped shell, self-managed context, live usage meter) and **PRO-LONG** (append-only external interaction log searched programmatically with code).
- **Desktop Surface (v2 direction):** Calm, intuitive Spaces backed by real local folders, where AI can generate and update tailored workspace UIs ("Desks") on Qurt's cohesive Design System (starting declaratively via `.qurt/desk.json`), with one-click progressive disclosure (*Under the Hood*) for power users.
- **Workspace Safety:** Invisible **Shadow Git** versioning (never colliding with a user's own `.git`) providing plain-English Undo, History, and Diff Review, plus policy boundary Risk Cards.
- **Provider Freedom:** Supports **official Sign in with ChatGPT** (OAuth 2.0 + PKCE), **local models** (Ollama / LM Studio / OpenAI-compatible), and **BYOK API keys / gateways**, preferring native provider web search when available.

Current codebase baseline (`v0.1.x` → `v2.0` transition):
- Desktop app built with Electron 40 + Vite + React 18 + TypeScript + Tailwind + Radix UI + Vitest v4.
- See `docs/sdlc/initiatives/001-qurt-v2/intent.md` for the approved v2 north star and roadmap.

## Product Design Intent

- Make advanced agentic AI feel simple, calm, and intuitive for non-experts.
- Preserve user control, reversibility, and local-first file ownership.
- Support provider and model freedom without bias—always respecting official provider authentication and Terms of Service (never harvest or spoof consumer OAuth tokens).
- Use progressive disclosure: effortless coworking on the surface, full engine inspectability one click away.

## Architecture & Security Boundaries

| Layer | Directory | Rules |
| :--- | :--- | :--- |
| Main / Utility Runtime | `src/main/` | Owns agent engine, shell execution, Shadow Git, `safeStorage` secrets, file watchers, browser controller. No React/DOM imports. |
| Preload Bridge | `src/preload/` | Thin typed `contextBridge` APIs only. No business logic or raw Node exposure. |
| Shared Contracts | `src/shared/` | Pure TypeScript types, IPC channels, Zod schemas, shared policy helpers. No `electron` or `node:*` runtime imports. |
| Renderer UI | `src/renderer/` | React UI, Desk views, stores, UI caches. **NEVER** import `node:*` built-ins, `electron`, or handle raw API keys/OAuth tokens in new v2 code. |

Boundary invariants are enforced deterministically by `npm run check:boundaries`.

## AI-Native SDLC Workflow

Follow `docs/sdlc/PLAYBOOK.md`:

- **Fast Path** (small bug fixes, typos, tiny refactors, test additions):
  Create a branch → write a failing regression test (for bugs) → implement fix → run `npm run verify`.
- **Full Loop** (new features, runtime/harness changes, IPC/storage changes, UI redesigns):
  1. **Plan:** Create or update `docs/sdlc/initiatives/<NNN-slug>/intent.md` (template: `docs/sdlc/templates/intent.md`).
  2. **Design:** Write `spec.md` (template: `docs/sdlc/templates/spec.md`) after loading relevant `.agents/skills/*/SKILL.md`.
  3. **Build:** Write `plan.md`, work on a dedicated feature branch, and add co-located tests as you build.
  4. **Verify:** Run `npm run verify` (and `npm run build` at the end of larger changes).
  5. **Review:** Check the diff against `docs/sdlc/templates/REVIEW.md`.

### Repo Skills (Advisory Institutional Knowledge)

Before modifying a subsystem, read the matching skill file:
- `.agents/skills/qurt-architecture/SKILL.md` — Electron boundaries, IPC, secrets, Shadow Git
- `.agents/skills/qurt-harness-design/SKILL.md` — FreeHand + PRO-LONG invariants, model auth/search compliance
- `.agents/skills/qurt-desk-design-system/SKILL.md` — `.qurt/desk.json`, Radix UI kit, progressive disclosure
- `.agents/skills/qurt-testing-evals/SKILL.md` — Vitest patterns, anti-tampering rules, evals
- `.agents/skills/qurt-user-copy/SKILL.md` — Plain-English non-technical copy rules

## Build, Lint & Verification Commands

Use fast targeted commands during your inner loop, and always run `npm run verify` before finishing work:

```bash
# Development
npm install
npm run dev

# Fast inner-loop checks
npx vitest run path/to/file.test.ts
npm run typecheck          # checks tsconfig.json + tsconfig.node.json
npm run lint               # ESLint flat config
npm run check:boundaries   # architectural, secret, .only, and SDLC checks

# Full verification gate (run before finishing any task)
npm run verify             # typecheck + lint + check:boundaries + test

# Coverage & production build (tend to run at the end of larger tasks)
npm run test:coverage
npm run build
```

## Testing Standards & Anti-Tampering Policy

- **Runner & Environments:** Vitest v4 (`vitest.config.ts`). Default environment is `happy-dom`. For Node / main-process / filesystem / Shadow Git / shell / script tests, add `// @vitest-environment node` on line 1.
- **Co-located Tests:** Every new service, store, parser, Zod schema, IPC contract, and utility MUST ship with co-located `*.test.ts` / `*.test.tsx` tests.
- **Bug Fix Regression Rule:** Every bug fix MUST include a regression test that fails without the fix and passes with it.
- **Adversarial Safety Tests:** Path containment, shell policy gates, Shadow Git rollback, Desk schema validation, and secret isolation MUST include negative/edge-case tests.
- **Isolation:** Filesystem/main tests MUST use isolated temp dirs (`mkdtempSync(join(tmpdir(), "qurt-..."))`) cleaned up in `afterEach`, and mock `electron` cleanly (see `src/main/services/memoryStore.test.ts`).
- **UI Testing:** Use `@testing-library/react` asserting user-visible roles, labels, and interactions—not internal component state.
- **Anti-Tampering (Strict):**
  - **NEVER** delete, `.skip`, or weaken existing test assertions just to make tests pass.
  - **NEVER** commit `.only` (`it.only`, `describe.only`, `test.only`) — blocked by `npm run check:boundaries`.
  - If a requirement legitimately changed and an existing test must change, explain why in the commit message / PR description.
  - Do not silence TypeScript errors with `as any`, `@ts-ignore`, or `@ts-expect-error` without an inline justification comment.

## UI And Typography

- Use Radix-based primitives from `src/renderer/shared/components/ui/` for new controls.
- Prefer path aliases (`@/...`) over deep relative imports.
- Keep reusable UI parts in `src/renderer/shared/components/`.

## Content Tone Rules

- FAQ (`docs/faq/`), Updates (`docs/updates/`), Risk Cards, and safety UI copy must be user-facing and non-technical.
- Never mention internal implementation details (file paths, stores, frameworks, architecture moves) or git jargon (`commit`, `HEAD`, `worktree`, `rebase`) in user-facing text.
- Keep wording calm, concise, and focused on user value and outcomes.

## Git & Commit Message Convention

- Always create a feature/chore branch for major changes (`feat/...`, `fix/...`, `chore/...`, `refactor/...`).
- Use [Conventional Commits](https://www.conventionalcommits.org/) enforced by `commitlint.config.js`:
  - Format: `<type>(optional-scope): <short imperative description>`
  - Allowed types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`
  - Max header length: `100` characters; max body line length: `200` characters.
- Git hooks:
  - `.husky/pre-commit`: runs `npm run typecheck` and `npm run check:boundaries`
  - `.husky/commit-msg`: runs `commitlint`
  - `.husky/pre-push`: runs full `npm run verify`
- GitHub CLI (`gh`): use `gh pr create`, `gh pr checks --watch`, and `gh issue list` / `gh issue view` for PRs, CI status, and issue triage (see `docs/sdlc/PLAYBOOK.md`).

## Definition of Done

Before claiming a task is complete:
1. New code has co-located unit tests (and bug fixes have regression tests).
2. `npm run verify` passes with zero errors (`typecheck`, `lint`, `check:boundaries`, `test`).
3. No existing tests were skipped or weakened without documented requirement changes.
4. For major changes, `npm run build` succeeds and the linked SDLC artifact (`intent.md` / `spec.md` / `plan.md`) is up to date.
5. User-facing copy follows the Content Tone Rules above.
