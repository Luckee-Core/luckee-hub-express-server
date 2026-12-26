import type { ActivityKind } from './types';

type RouteRule = {
  method: string;
  pattern: RegExp;
  kind: ActivityKind;
  label: (projectId: string | null, query: Record<string, unknown>) => string;
};

const withProject = (verb: string) => (projectId: string | null) =>
  projectId ? `${verb} ${projectId}` : verb;

/** Order matters: first match wins. `([^/]+)` captures the project id where there is one. */
const RULES: RouteRule[] = [
  {
    method: 'GET',
    pattern: /^\/api\/projects\/?$/,
    kind: 'load-servers',
    label: (_id, query) => (query.live === 'true' || query.live === '1' ? 'Load servers (live check)' : 'Load servers'),
  },
  { method: 'GET', pattern: /^\/api\/projects\/([^/]+)\/runtime$/, kind: 'check-server', label: withProject('Check') },
  { method: 'POST', pattern: /^\/api\/terminals\/sync$/, kind: 'terminal-sync', label: () => 'Terminal sync (full)' },
  { method: 'GET', pattern: /^\/api\/terminals\/?$/, kind: 'terminal-list', label: () => 'Terminal list' },
  { method: 'DELETE', pattern: /^\/api\/terminals\/[^/]+$/, kind: 'terminal-kill', label: () => 'Kill terminal' },
  { method: 'POST', pattern: /^\/api\/launcher\/projects\/([^/]+)\/run$/, kind: 'start', label: withProject('Start') },
  { method: 'POST', pattern: /^\/api\/launcher\/projects\/([^/]+)\/launch$/, kind: 'launch', label: withProject('Launch') },
  {
    method: 'POST',
    pattern: /^\/api\/launcher\/projects\/([^/]+)\/run-storage-express$/,
    kind: 'start-storage',
    label: withProject('Start storage'),
  },
  {
    method: 'POST',
    pattern: /^\/api\/launcher\/projects\/([^/]+)\/restart-storage-express$/,
    kind: 'restart',
    label: withProject('Restart storage'),
  },
  { method: 'POST', pattern: /^\/api\/launcher\/projects\/([^/]+)\/setup$/, kind: 'setup', label: withProject('Set up') },
  { method: 'POST', pattern: /^\/api\/launcher\/projects\/([^/]+)\/close$/, kind: 'stop', label: withProject('Stop') },
  {
    method: 'POST',
    pattern: /^\/api\/launcher\/projects\/([^/]+)\/close-storage-express$/,
    kind: 'stop-storage',
    label: withProject('Stop storage'),
  },
  {
    method: 'POST',
    pattern: /^\/api\/launcher\/projects\/([^/]+)\/open-(cursor|chrome|folder)$/,
    kind: 'open-app',
    label: withProject('Open'),
  },
  { method: 'GET', pattern: /^\/api\/launcher\/jobs\/[^/]+$/, kind: 'job-status', label: () => 'Job status' },
  { method: 'GET', pattern: /^\/api\/system-metrics\/?$/, kind: 'metrics', label: () => 'System metrics' },
  { method: 'GET', pattern: /^\/api\/system-map\/?$/, kind: 'other', label: () => 'System map' },
  { method: 'GET', pattern: /^\/api\/system-map\/layout$/, kind: 'other', label: () => 'System map layout' },
  { method: 'PUT', pattern: /^\/api\/system-map\/layout$/, kind: 'other', label: () => 'Save system map layout' },
  {
    method: 'POST',
    pattern: /^\/api\/code-control\/software-systems\/([^/]+)\/import$/,
    kind: 'import',
    label: withProject('Import'),
  },
  { method: '*', pattern: /^\/api\/projects\/(hub-config|ui-preferences)/, kind: 'config', label: () => 'Hub config' },
  {
    method: '*',
    pattern: /^\/api\/projects\/([^/]+)\/local-database/,
    kind: 'other',
    label: withProject('Local database'),
  },
];

export type ClassifiedRoute = { kind: ActivityKind; label: string; projectId: string | null };

/** Maps an `/api` request to an operation kind and a readable label. */
export const classifyRoute = (method: string, path: string, query: Record<string, unknown>): ClassifiedRoute => {
  for (const rule of RULES) {
    if (rule.method !== '*' && rule.method !== method) continue;
    const match = rule.pattern.exec(path);
    if (!match) continue;
    const projectId = rule.kind === 'config' ? null : (match[1] ?? null);
    return { kind: rule.kind, label: rule.label(projectId, query), projectId };
  }
  return { kind: 'other', label: `${method} ${path}`, projectId: null };
};
