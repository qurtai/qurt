# Qurt AI-Native SDLC Playbook

This playbook defines how humans and AI coding agents build `qurt` together. It adapts Anthropic's *AI-Native SDLC Playbook* for a fast-moving solo/small-team desktop project: **zero bureaucracy, clear artifact handoffs, advisory skills, and deterministic guardrails.**

---

## Core Principle

When AI coding agents make writing code fast, quality and speed come from three habits:
1. **Think before coding** via short, version-controlled Markdown artifacts (`intent.md` → `spec.md` → `plan.md`).
2. **Teach institutional knowledge once** via focused skills in `.agents/skills/`.
3. **Enforce invariants deterministically** via scripts, git hooks, tests, and CI—never relying on memory alone.

---

## Choosing the Right Path

| Change Size | Examples | Required Workflow |
| :--- | :--- | :--- |
| **Fast Path** | Bug fix, copy tweak, small refactor, test addition, dependency patch | Branch → failing test (for bugs) → fix → `npm run verify` → PR |
| **Full Loop** | New user-facing feature, harness/runtime change, IPC or storage change, UI redesign, security/safety change | `intent.md` → `spec.md` → `plan.md` → branch + build → `npm run verify` → PR review |

---

## The Six-Stage Continuous Loop

```text
1. Plan (intent.md)
   ↓
2. Design (spec.md + relevant .agents/skills/)
   ↓
3. Build (plan.md + feature branch + incremental tests)
   ↓
4. Test & Evals (npm run verify + harness evals)
   ↓
5. Review & Ship (PR template + REVIEW.md + CI green + release)
   ↓
6. Maintain (user feedback, bug reports, regressions → new intent.md)
```

### Stage 1 — Plan (`docs/sdlc/initiatives/<NNN-slug>/intent.md`)
- Capture the **why** in plain human language before designing solutions.
- Document user value, constraints, explicit non-goals, and open questions.
- Copy from `docs/sdlc/templates/intent.md`.

### Stage 2 — Design (`docs/sdlc/initiatives/<NNN-slug>/spec.md`)
- Collapse product requirements and technical design into one crisp spec.
- Load relevant skills from `.agents/skills/` before finalizing architecture, harness behavior, UI, or safety boundaries.
- Define data/IPC contracts, error/edge states, security invariants, and concrete acceptance criteria.
- Copy from `docs/sdlc/templates/spec.md`.

### Stage 3 — Build (`docs/sdlc/initiatives/<NNN-slug>/plan.md` + Code)
- Create a short file-level execution checklist (`plan.md`) on a dedicated git branch.
- Write co-located tests alongside every new module (`*.test.ts` / `*.test.tsx`).
- Use fast inner-loop feedback (`npx vitest run <file>`, `npm run typecheck`) as you go.

### Stage 4 — Test & Evals
- Run the full deterministic verification suite before finishing:
  ```bash
  npm run verify
  ```
- As the v2 agent harness lands (Phase 1+), run harness regression evaluations whenever prompts, shell execution, memory/log search, or model routing changes.
- **Anti-tampering rule:** Never delete, skip, or weaken existing assertions to make a failing test pass.

### Stage 5 — Review & Ship
- Review the diff against `docs/sdlc/templates/REVIEW.md` and `.github/PULL_REQUEST_TEMPLATE.md`.
- Push the feature branch and open a PR with GitHub CLI (`gh`):
  ```bash
  git push -u origin <branch-name>
  gh pr create --fill
  gh pr checks --watch
  ```
- Focus human review on **judgment, UX quality, and safety boundaries**—let CI, ESLint, TypeScript, and boundary checks verify mechanical hygiene.
- Follow Conventional Commits (enforced by `commitlint`).

### Stage 6 — Maintain & Loop Back
- Inspect incoming issues (`gh issue list`, `gh issue view <num>`) and release/CI runs (`gh run list`).
- Real user pain points, production crashes, and harness eval failures feed directly back into a new `intent.md` (or a Fast Path bug fix with a regression test linked via `Closes #<num>`).

---

## Two Layers of Control

| Layer | Location | Role |
| :--- | :--- | :--- |
| **Skills (Advisory)** | `.agents/skills/*/SKILL.md` | Teaches agents *how* Qurt is built (architecture, harness invariants, design system, testing patterns, copy tone). |
| **Hooks & Gates (Deterministic)** | `scripts/sdlc/check-boundaries.mjs`, `eslint.config.mjs`, `.husky/*`, `.github/workflows/build-desktop.yml` | Hard programmatic checks that cannot be forgotten or talked around. |
