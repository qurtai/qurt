---
name: qurt-testing-evals
description: Vitest environments, Testing Library patterns, temp-dir isolation, anti-tampering integrity rules, and harness evaluation conventions for Qurt.
---

# Qurt Testing & Evals Guidelines

Consult this skill whenever writing tests, fixing bugs, or evaluating agent harness behavior.

## 1. Test Stack & Environments
- Runner: **Vitest v4** (`vitest.config.ts`).
- Default environment is `happy-dom` (ideal for React components, hooks, stores, and pure utilities).
- For **Node / Electron Main / Filesystem / Shadow Git / Shell / Script tests**, add this directive on line 1 of the test file:
  ```ts
  // @vitest-environment node
  ```
- Global setup (`src/test/setup.ts`) automatically mocks `electron-log/renderer` and `electron-log/main` and loads `@testing-library/jest-dom`.

## 2. Fast Inner Loop vs. Full Verification
- While iterating on a module, run targeted tests:
  ```bash
  npx vitest run src/path/to/file.test.ts
  ```
- Before finishing any task, run the full verification suite:
  ```bash
  npm run verify
  ```

## 3. Required Testing Patterns
- **Co-location:** Place tests right next to the unit under test (`foo.ts` → `foo.test.ts`, `Bar.tsx` → `Bar.test.tsx`).
- **Bug Fixes:** Write a failing regression test reproducing the bug before/with the fix.
- **Safety & Boundaries:** Every path validator, shell policy gate, Zod Desk schema, Shadow Git operation, and credential guard must include negative/adversarial tests (path traversal, denied commands, malformed JSON, empty/corrupt state).
- **Filesystem Isolation:** Use `mkdtempSync(join(tmpdir(), "qurt-<feature>-"))` and always clean up in `afterEach` (`rmSync(dir, { recursive: true, force: true })`). Mock `electron` cleanly (`app.getPath`, `safeStorage`).
- **React UI Tests:** Query by accessible roles/labels/text (`screen.getByRole`, `screen.getByText`) and verify real user interactions (`fireEvent` / user actions)—avoid asserting internal component state or CSS class names.

## 4. Strict Anti-Tampering Rules
- **NEVER** delete, `.skip`, or weaken assertions in an existing test to turn a failing run green.
- **NEVER** commit `.only` (`it.only`, `describe.only`, `test.only`) — enforced deterministically by `npm run check:boundaries`.
- **NEVER** mock away the unit you are supposed to be testing.
- If a product requirement genuinely changed and an existing test must be updated, note the reason explicitly in the commit message / PR description.

## 5. Harness Evals (Phase 1+)
- Keep deterministic offline evals (mocked model / scripted shell scenarios testing long-horizon `transcript.jsonl` lookup, budget meter handling, and `.qurt/desk.json` recovery) separate from optional live-API benchmarks so CI stays fast, cheap, and deterministic.
