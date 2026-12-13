import {
  describeRegistrationError,
  fetchExposedCatalog,
  fetchMainGateway,
  fetchProjectRegistration,
} from '../../utils/main-gateway';
import type { SetupStageCheck, SetupStageContext } from '../../utils/setup-stages';

/** Cold start of dispatcher + storage + API through the gateway can take a while (dispatcher ADR 011). */
const COLD_START_TIMEOUT_MS = 150_000;

export type VerifyCheckDefinition = {
  id: string;
  label: string;
  run: () => Promise<Omit<SetupStageCheck, 'id' | 'label'>>;
};

const pass = (detail: string) => ({ status: 'pass' as const, detail });
const fail = (detail: string) => ({ status: 'fail' as const, detail });
const skip = (detail: string) => ({ status: 'skipped' as const, detail });

/**
 * The verify checks, in order (ADR 040). Every call goes through the main gateway, the way the laptop
 * will call: gateway health, registration, storage health and meta, the exposed catalog, and one
 * read-only API endpoint from that catalog.
 * Read-only apart from the lazy starts the gateway does on the first request.
 */
export const buildVerifyChecks = (ctx: SetupStageContext): VerifyCheckDefinition[] => {
  const p = ctx.projectId;
  const has = (role: string): boolean => ctx.entry.repos.some((repo) => repo.role === role);
  const viaGateway = has('dispatcher');

  return [
    {
      id: 'verify-gateway',
      label: 'Main gateway is up',
      run: async () => {
        const response = await fetchMainGateway('/api/dispatcher/health', { auth: 'none' });
        return response.ok ? pass('GET /api/dispatcher/health') : fail(response.error ?? 'Not reachable');
      },
    },
    {
      id: 'verify-registration',
      label: 'Project registered',
      run: async () => {
        if (!viaGateway) return skip('No dispatcher repo');
        const response = await fetchProjectRegistration(p);
        if (!response.ok || !response.data) return fail(describeRegistrationError(response));
        return response.data.registered ? pass(`Project ${p} and its session tables exist`) : fail('Not registered: run the Main gateway stage');
      },
    },
    {
      id: 'verify-storage-health',
      label: 'Storage answers through the gateway',
      run: async () => {
        if (!viaGateway || !has('storage')) return skip('No dispatcher or storage repo');
        const response = await fetchMainGateway(`/${p}/api/storage/health`, { auth: 'gate', timeoutMs: COLD_START_TIMEOUT_MS });
        return response.ok ? pass(`GET /${p}/api/storage/health`) : fail(response.error ?? `HTTP ${response.status}`);
      },
    },
    {
      id: 'verify-storage-meta',
      label: 'Tables and seed rows',
      run: async () => {
        if (!viaGateway || !has('storage')) return skip('No dispatcher or storage repo');
        const response = await fetchMainGateway<{ tables?: Record<string, { rowCount: number }> }>(`/${p}/api/storage/meta`, {
          auth: 'gate',
          timeoutMs: COLD_START_TIMEOUT_MS,
        });
        if (!response.ok) return fail(response.error ?? `HTTP ${response.status}`);
        const tables = Object.entries(response.data?.tables ?? {});
        if (tables.length === 0) return fail('Storage reports no tables: run the Database stage');
        return pass(tables.map(([name, info]) => `${name} (${info.rowCount})`).join(', '));
      },
    },
    {
      id: 'verify-catalog',
      label: 'Endpoints exposed on the gateway',
      run: async () => {
        if (!viaGateway) return skip('No dispatcher repo');
        const read = async () => {
          const response = await fetchExposedCatalog();
          const endpoints = (response.data?.endpoints ?? []).filter((endpoint) => endpoint.projectId === p);
          const error = (response.data?.errors ?? []).find((entry) => entry.projectId === p)?.error;
          return { response, endpoints, error };
        };
        let result = await read();
        if (result.response.ok && (result.endpoints.length === 0 || result.error)) {
          await fetchMainGateway('/api/dispatcher/config/reload', { auth: 'admin', method: 'POST', timeoutMs: COLD_START_TIMEOUT_MS });
          result = await read();
        }
        if (!result.response.ok) return fail(result.response.error ?? 'Exposed catalog unavailable');
        if (result.error) return fail(result.error);
        return result.endpoints.length > 0 ? pass(`${result.endpoints.length} endpoints at /${p}/api/...`) : fail('No exposed endpoints');
      },
    },
    {
      id: 'verify-api-health',
      label: 'API answers through the gateway',
      run: async () => {
        if (!viaGateway || !has('express')) return skip('No dispatcher or API repo');
        // The API exposes only its own routes (e.g. /api/data/...), so call its first read-only list
        // endpoint. A health row outside the service prefix would break the project's whole catalog.
        const catalog = await fetchExposedCatalog();
        const target = (catalog.data?.endpoints ?? []).find(
          (endpoint) =>
            endpoint.projectId === p &&
            endpoint.method === 'GET' &&
            !endpoint.serviceId.endsWith('-storage') &&
            !endpoint.path.includes(':'),
        );
        if (!target) return { status: 'warn' as const, detail: 'No read-only API endpoint exposed to call' };
        const response = await fetchMainGateway(target.path, { auth: 'gate', timeoutMs: COLD_START_TIMEOUT_MS });
        return response.ok ? pass(`GET ${target.path}`) : fail(`GET ${target.path}: ${response.error ?? `HTTP ${response.status}`}`);
      },
    },
  ];
};
