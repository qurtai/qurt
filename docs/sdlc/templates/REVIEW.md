# Review Checklist (`REVIEW.md`)

Use this checklist before merging any non-trivial PR. Let automation handle formatting, types, and linting; focus human and agent review on **correctness, safety, and UX**.

## 1. Alignment & Scope
- [ ] Matches the linked `intent.md` and `spec.md` (no unrequested scope creep).
- [ ] Non-goals were respected.

## 2. Architecture & Security Boundaries
- [ ] No API keys, OAuth tokens, or secrets are passed to or stored in `src/renderer/`.
- [ ] No `node:*` built-ins or direct `electron` imports exist in `src/renderer/`.
- [ ] File and shell operations enforce workspace containment and policy gates.
- [ ] Provider integrations strictly respect official authentication and Terms of Service.

## 3. Workspace Safety & Reversibility
- [ ] Agent-initiated file mutations are checkpointed (Shadow Git / safe trash) and reversible.
- [ ] User-facing safety prompts and error messages avoid git/internal jargon.

## 4. Test Integrity & Verification
- [ ] New logic has co-located unit tests; bug fixes have regression tests.
- [ ] No existing tests were skipped, deleted, or weakened to force a green run.
- [ ] `npm run verify` passed cleanly.

## 5. UX & Content Tone
- [ ] UI uses Radix primitives (`src/renderer/shared/components/ui/`) and `@/...` path aliases.
- [ ] User-facing copy (FAQ, Updates, Risk Cards, empty states) is clear, calm, and non-technical.
