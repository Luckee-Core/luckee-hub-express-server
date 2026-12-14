# 040 — Setup stages

## Status

Accepted (2026-12-13)

## Context

Setup used to clone and install (ADR 012) and stop there. Getting a Code Control dispatcher project callable from the laptop still took hand work: create the database and apply migrations, write each repo's `.env`, register the project dispatcher on the studio main gateway, then test with curl. Setup now owns all of it, as separate stages that can each be probed and re-run on their own.

## Decision

### Stages

| # | Stage | Folder | Owns |
|---|---|---|---|
| 1 | `repos` | `src/services/setup-repos/` | Clone, Cursor workspace, hub.local.json paths, npm install (the old `processSetupProject` job, ADR 012) |
| 2 | `database` | `src/services/setup-database/` | Postgres running, storage `.env` `DATABASE_URL` → `{project_snake}`, `npm run db:apply-migrations` (schema + seeds) |
| 3 | `env` | `src/services/setup-env/` | Hub wiring keys in the storage, dispatcher and API `.env` files; dispatcher spawn folders exist |
| 4 | `gateway` | `src/services/setup-gateway/` | Main gateway registration (gateway ADR 018) |
| 5 | `verify` | `src/services/setup-verify/` | Read-only checks through the main gateway, the way the laptop calls |
| 6 | `handoff` | `src/services/setup-handoff/` | Base URL, header, endpoints and sample curls; opt-in Try |

Each stage folder exports a `SetupStageDefinition` (`src/utils/setup-stages/types.ts`): `probe(ctx)`, and except `handoff`, `planSteps(ctx)` and `run(ctx, reporter)`.

- Stages never import each other, apart from `handoff` reading the last `verify` result. Shared code lives in `src/utils/setup-stages/` (contract, context, job runner, lock) and `src/utils/main-gateway/` (gateway client).
- `resolveStageContext(projectId)` rebuilds the context from the catalog and hub.local.json. The orchestrator calls it before every stage, because earlier stages write paths and `.env` files.
- A probe is read-only and returns `ready | pending | blocked | failed` with checks (`pass | warn | fail | pending | skipped`). `blocked` names the stage that must be ready first. `warn` never holds a stage back.
- Stages are idempotent: a second run changes nothing.

### Routes

| Route | Purpose |
|---|---|
| `GET /api/projects/:id/setup-stages` (`?stage=` for one) | All stage probes, in parallel |
| `POST /api/projects/:id/setup-stages/run` `{ stages? }` | One job running the listed stages, or every runnable stage, in order; stops at the first failure |
| `GET /api/projects/:id/setup-handoff` | The laptop handoff |
| `POST /api/projects/:id/setup-handoff/try` `{ method, path, body? }` | One call through the main gateway to an exposed endpoint of the project |
| `POST /api/launcher/projects/:id/setup` | Unchanged response; now runs every stage |

Jobs are launcher jobs polled with `GET /api/launcher/jobs/:jobId`. Ids are `setup-{projectId}-{stages}-{ts}`. Each step carries `stageId`. `startSetupJob` writes a heartbeat every 30 s so quiet steps (migrations, cold starts) are not expired by the 2-minute stale rule.

**Lock.** A setup run returns the project's running setup job instead of starting another, and refuses while a launch job is running (`findActiveProjectJob`).

### What each stage writes

- **`database`:** copies `.env.example` to `.env` when there is none, then sets `DATABASE_URL` to `postgresql://{user}@127.0.0.1:5432/{project_snake}`. It runs the storage repo's own migration script, which tracks applied files in `schema_migrations` (storage template ADR 011); its `--status --json` mode is the probe. It replaces the local-database service for storage projects (ADR 011).
- **`env`:** like `PORT` (ADR 039), only keys the repo declares in `.env.example`:
  - storage: `STORAGE_SERVICE_NAME`, `STORAGE_BIND_HOST`;
  - dispatcher: `MAIN_GATEWAY_URL` (loopback, the hub's gateway port), `MAIN_GATEWAY_PROJECT_ID`, `DISPATCHER_SPAWN_ROOTS` (the project folder), `DISPATCHER_BIND_HOST`;
  - API: `EXPRESS_GATEWAY_URL`, `EXPRESS_GATEWAY_GATE_SECRET` from the hub `.env`.
  - API of a dispatcher project: the **Studio gateway** data plane: `CANONICAL_DATA_ACCESS_MODE=gateway`, `MAIN_GATEWAY_URL` (loopback), `MAIN_GATEWAY_PROJECT_ID`, and `DISPATCHER_GATE_SECRET` (the main gateway's gate secret from the hub `.env`). Storage credentials exist only when the project dispatcher spawns the API (dispatcher ADR 011), so an API started by hub Run reads storage through `:3010`. The dispatcher's own spawn still forces `direct`. Skipped when the API's mode is already set to something else, such as `direct` chosen on the Environment tab.

  It never writes secrets issued at spawn (gateway ADR 015). Empty keys it cannot fill are reported as warnings.
- **`gateway`:** `PUT /api/dispatcher/project-registrations/:id` with facts only (name, description, dispatcher and dispatcher-web folders, repo hint). The gateway derives the rows. It skips a project already registered, and never re-registers one that reports drift (an older shape, such as a custom prefix or `.env` secrets).
- **`verify`:**
  1. gateway health;
  2. registration;
  3. `GET /{p}/api/storage/health` and `/meta` (tables and row counts);
  4. the exposed catalog (one config reload if the project is missing);
  5. the first exposed read-only `GET` of the API service (e.g. `/{p}/api/data/...`). Projects don't expose `/api/health`, because exposed rows must sit under the service's dispatcher path prefix; one row outside it drops the project's whole catalog.

  Every check runs; the stage fails naming the first failure. The result is saved in `data/setup-verify/{projectId}.json`, which the probe reads.
- **`handoff`:** reads the gateway's `access` (public base URL, allowed client IPs) and exposed catalog. It warns about a loopback base URL, the IP allowlist and a missing verify. It never returns secret values. Try only accepts paths the project exposes.

### Hub `.env`

| Key | Used by |
|---|---|
| `MAIN_GATEWAY_URL`, `DISPATCHER_GATE_SECRET` | Gate calls (as before) |
| `MAIN_GATEWAY_ADMIN_SECRET` | The gateway's `DISPATCHER_INFRA_ADMIN_SECRET`, for registration |
| `EXPRESS_GATEWAY_URL`, `EXPRESS_GATEWAY_GATE_SECRET` | Copied into API repos that declare them |

## Consequences

- Add from Code Control → Setup → the handoff panel takes a dispatcher project to "callable from the laptop" with no hand edits, apart from values only a person has (an AI key) and the gateway's LAN settings.
- The gateway stage needs a gateway with the registration API (gateway ADR 018). Older gateways answer 404, and the stage says so.
- Projects without storage or dispatcher repos skip those stages.

## Related

- [011 – Local database service](./011-local-database-service.md)
- [012 – Project setup into luckee/](./012-project-setup-into-luckee.md)
- [038 – Code Control catalog and Play port leases](./038-code-control-catalog-and-play-ports.md)
- [039 – Hub owns ports](./039-hub-owns-ports.md)
