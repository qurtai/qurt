## Summary
- What does this change do and why?

## Linked SDLC Artifact
- Initiative / Spec: *(e.g., `docs/sdlc/initiatives/001-qurt-v2/intent.md` or `N/A — Fast Path bug fix`)*

## Verification
- [ ] `npm run verify` passes (`typecheck`, `lint`, `check:boundaries`, `test`)
- [ ] New code includes co-located unit tests (or regression test for bug fixes)
- [ ] No existing tests were skipped, deleted, or weakened without explanation

## Safety & Boundary Review
- [ ] No API keys, OAuth tokens, or secrets touch `src/renderer/`
- [ ] No `node:*` or direct `electron` imports added in `src/renderer/`
- [ ] User-facing copy avoids git and internal technical jargon
