# 036 — Add from Code Control

## Status

Accepted

## Context

Adding a project to the hub meant hand-writing a `data/projects.registry.json` entry (repos, roles, ports, migrations, tables) and then cloning repos. Code Control already knows every software system and its repos, so the hub should read them from it.

## Decision

### Reaching Code Control

Hub Express calls Code Control storage through the studio's main gateway, the same way Code Control's own Express does:

```text
POST {MAIN_GATEWAY_URL}/{CODE_CONTROL_GATEWAY_PROJECT_ID}/api/storage/v1/invoke
x-dispatcher-gate-secret: {DISPATCHER_GATE_SECRET}
{ "operation": "...", "args": [...] }
```

- `.env`: `MAIN_GATEWAY_URL`, `DISPATCHER_GATE_SECRET`, optional `CODE_CONTROL_GATEWAY_PROJECT_ID` (default `code-control`).
- Operations used: `getAllSoftwareSystems`, `getAllSoftwareSystemRepos`, `getSoftwareSystemById`, `getSoftwareSystemReposBySoftwareSystemId`.
- Client: `src/utils/code-control/`. Service: `src/services/code-control-catalog/`.

### Endpoints

- `GET /api/code-control/software-systems` — every system with repo count, roles and `hubProjectId` (linked by `codeControl.softwareSystemId`, or an unlinked entry whose id matches the kebab-cased name).
- `POST /api/code-control/software-systems/:id/import` — add the system to the registry, or refresh it when it is already there. Returns `{ projectId, created, repoNames, warnings }`.

### How an entry is built

- **Id:** kebab-cased system name (`Code Review Agents` → `code-review-agents`). An existing entry linked to a different system with the same id is a 400.
- **Repos**, in this order by Code Control role: `storage` → `storage-express` (`/api/storage/health`), `express` → `express` (`/api/health`), `web` / `console` → `nextjs`, `dispatcher` → `express` (`/api/health`), `dispatcher-web` → `nextjs`. Other roles (for example `gateway`, `mobile`) are skipped with a warning.
- **GitHub org:** the most common org across the repos becomes `githubOrg` (omitted when `Luckee-Core`); a repo in another org gets its own `githubOrg` on the repo row.
- **Ports:** a repo already in the entry keeps its ports. New repos take the next ports after the highest port in the registry. Code Control's `dispatcher_*_port` columns are studio ports and are not used.
- **Local database:** when there is a storage repo, `migrations/*.sql` is listed with the machine's `gh` login and each file's `CREATE TABLE` names become `expectedTables`. `databaseName` is the id in snake_case; Postgres defaults match the other entries. If GitHub can't be read the entry is still written, without `localDatabase`, and a warning says so.
- **Data plane:** the standard `CANONICAL_DATA_ACCESS_MODE` direct/gateway options when there is a storage and an express repo.
- **Refresh** keeps hand-edited fields (name, description, `supabase`, `expressEnv`, `webOpenPath`, data plane, local database settings) and replaces only repos, migration files and expected tables.
- `codeControl: { softwareSystemId, importedAt }` links the entry back.

### UI

Projects list header → **Add from Code Control** opens a modal listing the systems (search, hide ones already in the hub). Each row has **Add**, **Add & set up** (import, then the normal Setup job from [012](./012-project-setup-into-luckee.md)), or **Refresh** when already in the hub.

## Related

- [010 – Projects catalog](./010-projects-catalog-and-rename.md)
- [012 – Project setup into luckee/](./012-project-setup-into-luckee.md)
