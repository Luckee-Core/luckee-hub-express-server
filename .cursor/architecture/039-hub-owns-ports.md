# 039 — Hub owns ports

## Status

Accepted

## Context

Run allocates each project's API port (`processAllocatePorts`, ADR 038), exports it as `PORT` and waits for health on it. Several repos let their own `.env` win: they read `PORT` from the file on purpose, or load dotenv with `override: true`. The hub itself also deferred: `resolveExpressRunPort` exported the repo's `.env` PORT while `waitForExpressHealth` watched the allocated port.

The result: the API came up on its `.env` port (for example 3036), the hub watched the allocated one (3008), and after 180 s the job failed with "Express health check timed out". Web was never started.

## Decision

**Luckee Hub decides every port. A repo never picks its own.**

1. **The hub exports its own port.** `buildExpressPtyCommand` uses `merged.apiPort` (the allocated port). `resolveExpressRunPort` is gone. Console repos get the API URL from the hub's ports file (`getPreferredApiPort`).
2. **The hub writes its port into the repo before starting it.** `writeHubPortToEnv(dir, port)` sets `PORT=` in the repo's `.env`. It also sets `.env.local`, but only when that file already has `PORT`. This runs before the API starts (`processRunEmbedded`) and before Storage starts (`processRunStorageExpress`). Repos that load `.env` with override then land on the hub's port with no code change.
3. **Fail fast on the wrong port.** `waitForExpressHealth` returns `healthy | timeout | wrong_port`. Sometimes the repo's API listens on another port in 3000–3999 for 15 s while the assigned port stays empty, for example because its code hardcodes a port. The job then fails with "API started on :X, but Luckee Hub assigned :Y" instead of waiting out the 180 s timeout.

Repos should still honor `process.env.PORT` and not override it. Step 2 is what makes the hub correct even when they don't.

## Files

- `src/utils/projects/write-hub-port-to-env.ts`
- `src/utils/projects/wait-for-project-ready.ts`: `waitForExpressHealth` / `ExpressHealthWait`
- `src/services/terminals/spawn-project-pty.ts`: `buildExpressPtyCommand`
- `src/services/terminals/process-run-embedded.ts`
- `src/services/launcher/process-run-storage-express.ts`
- `src/services/launcher/process-repo-dev-server.ts`
