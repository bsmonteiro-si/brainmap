# E2E specs read results of async `executeJs` snippets that never arrive

Observed 2026-12-03 while writing `tests/e2e/untitled-tab-close.spec.ts`.

`executeJs` does not await promises. A snippet of the form `(async () => { ...; return value; })()` comes back as an empty value. Two existing specs read such results:

- `canvas-undo-scope.spec.ts` `afterAll` reads the workspace root this way and guards with `typeof wsRoot === "string" && wsRoot`. The guard is always false, so the canvas file is never restored from the seed copy.
- `canvas-fullscreen.spec.ts` around line 131 assigns the result of an async snippet to `inFs`. Check whether the assertion that follows can ever fail.

## Fix

Replace those calls with `executeAsyncJs` from `tests/e2e/helpers.ts`, added on 2026-12-03, and run the two specs.
