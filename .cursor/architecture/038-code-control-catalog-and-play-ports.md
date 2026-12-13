# 038 — Code Control catalog and Play port leases

## Status

Accepted

## Context

The hub kept a committed `data/projects.registry.json` that duplicated Code Control (software systems, repos, ports). Import copied that data into git. Play used fixed registry ports and repo `.env` `PORT`, which conflicts when many projects share one laptop.

Code Control already exposes `getAllSoftwareSystems` and `getAllSoftwareSystemRepos` through the main gateway. The hub only needs machine-local paths, optional Supabase metadata, optional `webOpenPath`, and **port leases** on disk.

## Decision

### Catalog source

- **`loadProjectCatalog()`** (`src/utils/projects/load-project-catalog.ts`) calls Code Control on every `GET /api/projects` and caches a snapshot in `data/project-catalog.cache.json`. If the studio gateway is down, the list still returns **200** from the cache or from **`hub.local.json`** checkout paths (so you can **Play** `on-device-dispatcher` first), with `catalogWarning` on the response. **500** only when there is no cache and no local paths.
- Hub **project id** is the kebab slug of the system name (same ids as favorites and `data/ui-preferences.json`). The Code Control uuid is stored on `codeControl.softwareSystemId`. Lookups accept either id.
- The projects page lists only ids in **`data/hub-catalog-ids.json`** (the curated Luckee Hub list). Other active Code Control systems are not shown.
- **Add from Code Control** (hub web projects header) is how a system joins that list: `GET /api/code-control/software-systems` lists every active system with `inHub` / `setUpOnMachine`; `POST /api/code-control/software-systems/:id/add` appends its kebab id to `hub-catalog-ids.json` (idempotent; a system already matched by `matchHubCatalogSystem` returns its existing id). It copies no Code Control data — the catalog stays live.
- Inactive systems are omitted. Unsupported repo roles are skipped; warnings are attached to the project card.
- Entry shape is built in **`buildCatalogEntry()`** (repos, health paths, data plane, local-database hints from checkout conventions in ADR 011). Code Control `dispatcher_*` port columns are **ignored**.

### Machine-only fields (`hub.local.json`)

Per-project optional fields that Code Control does not store:

- `webOpenPath`, `supabase`, `storageStartWithRun`
- `ports` — sticky leases for storage, express, web, dispatcher, dispatcher-web
- Repo paths, `enabled`, workspace file, etc. (unchanged)

**One-time migration:** if `data/projects.registry.json` exists at startup, copy those optional fields and legacy port numbers into `hub.local.json`, then rename the file to `projects.registry.json.migrated`.

### Port allocation at Play

- **`processAllocatePorts()`** runs once per Play (and storage-only start) before any process binds, while Run/Setup exclusivity holds (enforced for Setup by `findActiveProjectJob`, ADR 040).
- Reserved ports: **3000**, **3001**, and **3010** when `MAIN_GATEWAY_URL` is loopback (this studio). **on-device-dispatcher** is the process on 3010, so Play assigns 3010 to that project. Minimum lease for every other project is **3002**.
- One `lsof` snapshot; reuse `hub.local.json` leases when still free; otherwise take the lowest free port ≥ 3002.
- Persist leases to `hub.local.json`; spawn with `PORT` from the lease (`mergeProjectConfig` does not prefer repo `.env` over the lease).
- When storage and API start together, upsert **`STORAGE_URL`** on the express `.env` to the storage lease. Web API URL uses the express lease as today.
- `/tmp/luckee-hub/{id}-ports.json` remains a probe cache derived from the lease.

### Removed

- Committed `projects.registry.json` as catalog
- `POST /api/code-control/software-systems/:id/import` (copying systems into a registry) and the **Refresh** action

The projects list uses **`GET /api/projects`** only; the Code Control routes serve the Add modal.

## Related

- [010 – Projects catalog](./010-projects-catalog-and-rename.md)
- [008 – Local launcher service](./008-local-launcher-service.md)
- [011 – Local database service](./011-local-database-service.md)
- [036 – Add from Code Control](./036-add-from-code-control.md) — superseded for catalog/import; gateway client unchanged