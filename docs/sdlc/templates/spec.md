# Spec: <Short Initiative Title>

- **Intent:** `./intent.md`
- **Status:** `draft` | `approved` | `implemented`
- **Relevant Skills Loaded:** *(e.g., `qurt-architecture`, `qurt-harness-design`, `qurt-desk-design-system`)*

## Overview
Concise summary of the technical and UX design.

## Architecture & Process Boundaries
- **Main / Utility Process (`src/main/`):**
- **Preload Bridge (`src/preload/`):**
- **Shared Contracts (`src/shared/`):**
- **Renderer UI (`src/renderer/`):**

## Data Models, Schemas & IPC Contracts
Define TypeScript interfaces, Zod schemas, file formats, or IPC events introduced or changed.

## UX States & Interaction Flow
- Empty / first-run state
- Active / streaming / background state
- Approval / Risk Card / error recovery state
- Power-user progressive disclosure state (if applicable)

## Safety & Security Invariants
- Credential isolation (keys/tokens never cross into renderer)
- Filesystem / workspace containment and rollback guarantees
- Provider policy / ToS compliance (if touching auth/models)

## Test & Eval Strategy
- Unit tests (`*.test.ts` / `*.test.tsx`, noting `// @vitest-environment node` where needed)
- Negative / adversarial safety tests
- Harness eval cases (if applicable)

## Acceptance Criteria
- [ ] Criterion 1 (observable, testable)
- [ ] Criterion 2
- [ ] `npm run verify` passes cleanly
