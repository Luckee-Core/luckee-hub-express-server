# 041 – Setup finds existing checkouts and gives each project its own workspace

## Status

Accepted (refines ADR 012 and 040, `repos` stage)

## Context

Several projects can live side by side in one folder, e.g. `~/github/my-bookkeeping-agent/` holds the bookkeeping app repos and the bookkeeping console repos, with one `my-bookkeeping-agent.code-workspace`. Setup for the console project then:

1. did not find its checkouts (it only looked in `{parent}/{projectId}/` and `{parent}/luckee/{projectId}/`), so it would clone fresh copies;
2. took "the only `.code-workspace` in the folder" as its own, adding its repos to the other project's workspace;
3. and Open in Cursor matched workspaces by "name contains repo name", so `my-bookkeeping-agent.code-workspace` matched the console repos too.

## Decision

1. **Find existing checkouts:** after the `{projectId}` and name folders, setup looks in the folders other projects already use (from `hub.local.json`), then in the folders beside them, then directly inside the luckee parent and `luckee/`, and uses the first one that already contains one of the project's repos.
2. **Own workspace:** setup uses `{projectId}.code-workspace` in the project folder. Another workspace file there is reused only when it already lists every one of this project's repos (a shared folder's workspace may list some of them); otherwise setup creates `{projectId}.code-workspace` (and records it in `hub.local.json` as before).
3. **Open in Cursor:** the configured `workspaceFile` still wins. When discovering, a workspace named exactly `{projectId}` or exactly a repo name wins; otherwise the longest matching name (the most specific) wins.

## Related

- [012 – Project setup into Luckee](./012-project-setup-into-luckee.md)
- [040 – Setup stages](./040-setup-stages.md)
