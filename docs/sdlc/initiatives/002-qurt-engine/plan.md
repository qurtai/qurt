# Plan: Phase 1 — The Qurt Engine & 2026 Auth Hub

- **Spec:** `./spec.md`
- **Branch:** `feat/002-qurt-engine`

## Ordered Execution Steps
1. [x] Step 1 — Update project configs (`package.json`, `tsconfig*.json`, `vitest.config.ts`) and create `plan.md`
2. [x] Step 2 — Define shared auth & engine contracts (`src/shared/ipc/channels.ts`, `src/shared/attachments.ts`, `src/shared/auth/*`, `src/shared/engine/*`) + unit tests
3. [x] Step 3 — Build main-process 2026 Auth Hub (`secretVault`, `chatgptOAuth`, `localDiscovery`, `providerRegistry`) + node unit tests
4. [x] Step 4 — Build main-process Qurt Engine (`localSearch`, `proLongLog`, `policyGate`, `shellRunner`, `usageMeter`, `runtimePrompt`, `freeHandLoop`, `eventBus`, `engineManager`) + node unit tests
5. [x] Step 5 — Wire main IPC (`auth.ipc.ts`, `engine.ipc.ts`) & preload bridges (`auth.api.ts`, `engine.api.ts`); remove legacy plaintext key IPC & Search Providers
6. [x] Step 6 — Rewire renderer stores, `useQurtChat`, Chat UI (meter, mid-flight steer, soft checkpoints, Risk Card, sidebar indicator), Settings UI (ChatGPT OAuth, Local Models, BYOK, Soft Limits), display-only tool registry + tests; remove legacy renderer agent/provider/search files
7. [x] Step 7 — Add deterministic offline harness eval suite (`src/main/engine/evals/harness.eval.test.ts`), run `npm run eval:harness`, `npm run verify`, and `npm run build`

## Planned File Changes
- `[MODIFY]` `package.json`, `tsconfig.json`, `tsconfig.node.json`, `vitest.config.ts` — explicit `zod` & `@ai-sdk/openai-compatible`, `eval:harness` script, remove `exa-js` and obsolete aliases
- `[NEW]` `src/shared/attachments.ts`, `src/shared/auth/{types,catalog}.ts`, `src/shared/engine/types.ts` (+ tests)
- `[MODIFY]` `src/shared/ipc/channels.ts` — add `ENGINE_*` & `AUTH_*`; remove plaintext key & `SEARCH_WEB` channels
- `[NEW]` `src/main/auth/{secretVault,chatgptOAuth,localDiscovery,providerRegistry}.ts` (+ tests)
- `[NEW]` `src/main/engine/{localSearch,proLongLog,policyGate,shellRunner,usageMeter,runtimePrompt,freeHandLoop,eventBus,engineManager}.ts` (+ tests)
- `[NEW]` `src/main/engine/evals/harness.eval.test.ts` — 5 deterministic offline harness evals
- `[NEW]` `src/main/ipc/{auth,engine}.ipc.ts`, `src/preload/api/{auth,engine}.api.ts`
- `[MODIFY]` `src/main/{index,ipc/index,ipc/app.ipc,services/appStore}.ts`, `src/preload/{index,api/app.api,types.d}.ts`, `src/env.d.ts`
- `[NEW]` `src/renderer/stores/{useAuthStore,useEngineStore}.ts` (+ tests), `src/renderer/features/chat/components/{UsageMeterBadge,SoftCheckpointBanner,EngineApprovalCard}.tsx` (+ tests)
- `[MODIFY]` `src/renderer/shared/hooks/useQurtChat.ts`, `src/renderer/features/chat/ChatPage.tsx`, `src/renderer/shared/components/{Chat,PromptInput,ModelSelector,RightSidebar/ChatItem,Settings/AiProviders,Settings}/index.tsx`, `src/renderer/agent/tools/registry.ts`
- `[DELETE]` Legacy Search Providers (`src/main/search-providers/`, `src/main/ipc/search.ipc.ts`, `src/preload/api/search.api.ts`, `src/shared/search-providers/`, `src/renderer/search-providers/`, `src/renderer/shared/components/Settings/SearchProviders/`) and v0.1 renderer agent/provider layer (`src/renderer/ai-providers/`, `src/renderer/services/ai-service.ts`, `src/renderer/services/qurt-chat-transport.ts`, `src/renderer/agent/tools/*/action.ts`)

## Verification Commands
```bash
npm run eval:harness
npm run verify
npm run build
```

## Manual Verification Checklist
- [ ] Legacy plaintext `apiKeys` migrate to `secret-vault.json` and wipe from `qurt-config.json`
- [ ] Settings → AI Providers supports Sign in with ChatGPT, Local Models detection, write-only BYOK keys, and Soft Checkpoints (with no Search Providers tab)
- [ ] Active runs survive switching chats, show sidebar running indicator, hydrate on return, support mid-flight steering, Risk Cards, and soft checkpoints
