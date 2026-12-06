# 036 — Add from Code Control

## Status

Superseded by [038 – Code Control catalog and Play port leases](./038-code-control-catalog-and-play-ports.md) for **catalog** and **import**. Gateway access below remains current.

## Context

Adding a project to the hub used to mean hand-writing `data/projects.registry.json` and using **Add from Code Control** to copy Code Control into that file. The hub now lists active systems directly from Code Control on each `GET /api/projects`; Setup clones repos and writes paths into `hub.local.json` only.

## Decision (still in force)

### Reaching Code Control

Hub Express calls Code Control storage through the studio's main gateway:

```text
POST {MAIN_GATEWAY_URL}/{CODE_CONTROL_GATEWAY_PROJECT_ID}/api/storage/v1/invoke
x-dispatcher-gate-secret: {DISPATCHER_GATE_SECRET}
{ "operation": "...", "args": [...] }
```

- `.env`: `MAIN_GATEWAY_URL`, `DISPATCHER_GATE_SECRET`, optional `CODE_CONTROL_GATEWAY_PROJECT_ID` (default `code-control`).
- Operations used: `getAllSoftwareSystems`, `getAllSoftwareSystemRepos`, `getSoftwareSystemById`, `getSoftwareSystemReposBySoftwareSystemId`.
- Client: `src/utils/code-control/`. Service: `src/services/code-control-catalog/`.

### Optional endpoint

- `GET /api/code-control/software-systems` — systems with repo roles and whether local setup paths exist (`hubProjectId`).

### Superseded (do not reintroduce)

- Committed `projects.registry.json` as catalog
- `POST .../import` and hub web import/refresh flows
- Assigning hub ports from registry defaults or Code Control `dispatcher_*` columns at catalog time — use **Play** port leases in [038](./038-code-control-catalog-and-play-ports.md)

## Related

- [010 – Projects catalog](./010-projects-catalog-and-rename.md)
- [012 – Project setup into luckee/](./012-project-setup-into-luckee.md)
- [038 – Code Control catalog and Play port leases](./038-code-control-catalog-and-play-ports.md)