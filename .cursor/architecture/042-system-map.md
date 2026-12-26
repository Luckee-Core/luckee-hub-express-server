# 042 — System map

## Status

Accepted

## Context

The web app's System Map page (web ADR 028) needs every moving part, its status, its endpoints and who calls it. That information is split across Hub, both studio gateways, each project's storage migrations and each caller's code.

## Decision

`GET /api/system-map` (`src/services/system-map/`, helpers in `src/utils/system-map/`) joins:

| Source | Gives |
|---|---|
| Hub catalog (saved copy) + live port check | projects, repos, what runs on this Mac |
| Main gateway `/api/gateway/catalog`, `/runtime-services`, `/api/dispatcher/exposed-catalog` | registered projects, studio status, endpoints |
| App-to-app gateway `/api/catalog/*` | routes open to other apps |
| `data/system-map/links.json` | who calls whom, with the source file of each link |
| `data/system-map/map-config.json` | the projects in the Main view, apps outside Hub |

`GET` / `PUT /api/system-map/layout` read and replace the user's arrangement in `data/system-map/layout.json`: box positions, labels, groups, line labels, planned lines, and `structures` (named project selections, each with its own positions, labels and groups). It is meant to be committed, like `ui-preferences.json`. `PUT` checks the whole body and never overwrites a file it cannot read. The last save wins if two tabs are open.

### Rules

1. **Read-only**, except for the layout file. It never starts a service. The catalog is read with `preferCache`, because a Code Control call can wake its storage. The gateway routes used only list state.
2. **No secrets** in the response. Service errors are cut to their first line, because the gateway stores log tails in them.
3. **Unknown is not zero.** Endpoint lists resolve as live → last seen (`last-seen.json`, gitignored) → migrations (`endpoints-from-code.json`) → unknown.
4. The app-to-app gateway's address is the main gateway's host with port 3115. `EXPRESS_GATEWAY_URL` is not used: it is the value copied into project repos, written from the studio's point of view.
5. Two Hub ids with exactly the same repos are shown once, preferring the favorite or registered id.

### `fetchMainGateway` fix

It cut the body to 20,000 characters **before** parsing. The exposed catalog is about 74 KB, so it always parsed to null, which also affected Setup's verify and handoff steps. The full body is now parsed and only the display text is cut.

## Consequences

- `links.json` is kept by hand; nothing records callers centrally (the gateway audit's `caller_id` is `default` when callers share one secret).
- `endpoints-from-code.json` was built by running each project's storage migrations in a throwaway Postgres on 2026-12-25. It is only used for dispatchers this Hub has never seen running.
