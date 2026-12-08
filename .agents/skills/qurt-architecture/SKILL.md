---
name: qurt-architecture
description: Electron process boundaries, typed IPC contracts, main-process credential storage, and Shadow Git workspace isolation rules for Qurt.
---

# Qurt Architecture Guidelines

Consult this skill before creating or modifying services, IPC channels, preload APIs, Electron windows, or storage layers.

## 1. Process Boundaries (Strict)

| Directory | Runtime | Responsibilities | Forbidden |
| :--- | :--- | :--- | :--- |
| `src/main/` | Electron Main / UtilityProcess | Agent engine runtime, shell execution, Shadow Git, credential storage (`safeStorage`), file watching, browser controller, auto-updates | React/DOM imports |
| `src/preload/` | Preload Bridge | Minimal, typed `contextBridge.exposeInMainWorld` methods | Business logic, raw Node API exposure |
| `src/shared/` | Shared Pure TS | IPC channel names, Zod schemas, shared TypeScript types, pure denylist/policy utilities | `electron` or `node:*` runtime imports (keep pure TS) |
| `src/renderer/` | Chromium Renderer | React UI, Desk rendering, Zustand state, Dexie UI cache, calm Coworker Panel | `node:*` imports, direct `electron` imports, raw API keys or OAuth tokens |

## 2. Credential & Secret Isolation
- Store API keys and OAuth tokens in the main/runtime process using Electron `safeStorage` (never plaintext files or renderer `localStorage`/IndexedDB).
- Never add new IPC methods that return raw API keys or OAuth bearer tokens to the renderer. Return connection status, account label, or capability metadata instead.
- All v2 LLM calls execute in the main/utility-process engine—not in `src/renderer/`.

## 3. Typed Event-Sourced IPC
- Register all IPC channel constants in `src/shared/ipc/channels.ts`.
- Define explicit request/response/event types in `src/shared/`.
- Long-running agent missions communicate from engine → renderer via typed stream/event messages (`AgentEventBus`) so switching Spaces in the UI never aborts an active run.

## 4. Workspace Safety & Shadow Git
- Never modify or overwrite a user's own `.git/` repository when providing Qurt version history.
- Keep Shadow Git metadata outside the workspace (e.g., under `{userData}/shadow-git/<workspaceHash>.git` using `GIT_DIR` and `GIT_WORK_TREE`).
- Exclude `.git/`, `node_modules/`, and oversized binaries (>25 MB, routed to lightweight safe-trash backup on delete/overwrite).
- Always snapshot before agent write bursts so rollback is deterministic and instant.
