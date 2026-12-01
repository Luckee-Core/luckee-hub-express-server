# 037 — Activity monitor and a non-blocking event loop

## Status

Accepted

## Context

The hub's main table sometimes took 30–60s to load and the hub felt slow at random moments. There was no timing data. Measuring showed why: most port checks ran synchronous `lsof` / `curl` / `sleep` via `execSync`. While those ran, Node answered **no** request, so everything queued behind them. One full terminal sync made 379 blocking `lsof` calls and froze the hub for 14.7s (more with every server running).

## Decision

### 1. Every `/api` request is an Activity operation

- `src/services/middleware/attach-activity-middleware.ts` opens an operation per `/api` request (not `/api/activity`, `/api/health` or OPTIONS) and runs the request inside it via `AsyncLocalStorage` (`src/utils/activity/activity-context.ts`).
- The browser sends `x-hub-op-id` (so its timing and ours join into one row) and `x-hub-trigger` (`user` | `page-load` | `poll` | `job`).
- `src/utils/activity/classify-route.ts` maps method + path to a kind (`load-servers`, `start`, `stop`, `terminal-sync`, …) and a label.
- Launcher jobs outlive their request. `writeJobFile` opens a background operation on the first write, takes over the request's later steps (`linkContinuation`), records each job message as a phase step, and ends on `completed` / `failed`.

### 2. Shell and network work is recorded as steps

- Wrap shell/HTTP work with `timedSync(name, detail, fn)` (marks the step **blocking**) or `timedAsync(name, detail, fn, kind)`. Both live in `src/utils/activity/timed-exec.ts`.
- Operations keep their first 200 steps in full plus a per-name summary (`stepSummary`) of all of them.

### 3. Freeze detector

`src/utils/activity/freeze-detector.ts`: a 50ms timer that fires 200ms+ late means the event loop was stuck. The freeze is recorded with the operations it overlapped and a cause built from overlapping blocking steps, e.g. `lsof ×379 (14.7s)`.

### 4. Storage

Memory ring (2,000 operations, 500 freezes) for the endpoints. Every finished operation and freeze is appended asynchronously to `data/activity/YYYY-MM-DD.jsonl` (gitignored). On startup the last two days are reloaded, so nodemon restarts keep history. Files older than 14 days are deleted.

### 5. Endpoints

- `GET /api/activity?since=<ms>` returns operations changed since `since` (newest first, max 500), freezes, `runningCount` and `serverNowMs`.
- `GET /api/activity/summary?windowMs=` returns p50 / p95 / max / failures per kind, plus freeze totals.

Both read memory only. They are mounted before the middleware, so they are never recorded.

### 6. Rule: no synchronous shell work on request paths

- Port checks read **one async listener snapshot** (`utils/projects/listener-snapshot.ts`, 2 `lsof` via `execFile`, `force: true` for a fresh one). It holds `cwdsByPort` and `listenersByPort` (pid + cwd).
- Start / stop / restart / launch use `utils/projects/port-probes-async.ts`: `resolveProjectPortsForRunAsync`, `killPortListenersOwnedByDirAsync` (`process.kill`, no `kill` subprocess), `waitForPortReleaseAsync`, `waitForOwnedNextWebUrlAsync`, `isApiRunningAsync`.
- Terminal sync takes one snapshot for all projects (`process-sync-terminal-sessions.ts`). Storage status tabs are checked against the storage repo, not as Next.js.
- Local Postgres (`utils/local-database/*`) runs through async `runShellCommand` (exec / spawn). `brew install` streams through `spawn` without blocking.
- Code Control import fetches migrations with async `gh`, 4 at a time.
- The synchronous helpers in `port-probes.ts` remain for leftovers (e.g. the non-live branch of `probeProjectStatus`). Every call is wrapped in `timedSync`, so any new use shows up as blocking on the Activity page.

## Consequences

- Measured: full terminal sync went from 15.9s with a 14.7s freeze to 1.05s with none. A live server list sent during it went from 14.5s to 7ms.
- New request-path code must use the snapshot / async helpers. If a blocking step shows up in Activity, that's a regression.
- Remaining `spawnSync` (open Chrome / Cursor / Finder, `git clone`, folder picker) is recorded as blocking and left as is until data says otherwise.
