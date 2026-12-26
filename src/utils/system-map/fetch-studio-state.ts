import type { SystemMapGateway } from '../../services/system-map/types';
import { timedAsync } from '../activity';
import { fetchExposedCatalog, fetchMainGateway, readMainGatewayConfig } from '../main-gateway';
import type { GatewayExposedCatalog } from '../main-gateway';

const EXPRESS_GATEWAY_PORT = '3115';
const TIMEOUT_MS = 8_000;

type RuntimeServiceRow = {
  projectId: string;
  tier: string;
  runtimeStatus: string;
  lastError: string | null;
};

type GatewayCatalogRow = { id: string; name: string; description: string };

type ExpressEndpointRow = { project_id: string; http_method: string; path: string };

type ExpressState = { gateway: SystemMapGateway; endpoints: ExpressEndpointRow[] | null };

export type StudioState = {
  gateways: SystemMapGateway[];
  /** Projects registered on the main gateway; null when it did not answer. */
  registered: GatewayCatalogRow[] | null;
  runtimeServices: RuntimeServiceRow[];
  exposedCatalog: GatewayExposedCatalog | null;
  /** Routes the app-to-app gateway has loaded; null when it did not answer. */
  expressEndpoints: ExpressEndpointRow[] | null;
};

/**
 * The app-to-app gateway runs beside the main gateway. `EXPRESS_GATEWAY_URL` is not used: it is the
 * value copied into project repos and is written from the studio's point of view (127.0.0.1).
 */
const getExpressGatewayUrl = (): string | null => {
  const config = readMainGatewayConfig();
  if ('error' in config) return null;
  const url = new URL(config.gatewayUrl);
  url.port = EXPRESS_GATEWAY_PORT;
  return url.origin;
};

const fetchExpressJson = async <T>(url: string): Promise<T> => {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = (await response.json()) as { success?: boolean; data?: T; error?: string };
  if (!body.success || body.data === undefined) throw new Error(body.error ?? 'Unexpected answer');
  return body.data;
};

const fetchExpressState = async (): Promise<ExpressState> => {
  const url = getExpressGatewayUrl();
  const base = { id: 'express' as const, name: 'App-to-app gateway', url };
  try {
    if (!url) throw new Error('MAIN_GATEWAY_URL is not set');
    const overview = await fetchExpressJson<{ projects: { projectId: string }[] }>(`${url}/api/catalog/overview`);
    const lists = await Promise.all(
      overview.projects.map(({ projectId }) =>
        fetchExpressJson<{ endpoints: ExpressEndpointRow[] }>(
          `${url}/api/catalog/projects/${encodeURIComponent(projectId)}/exposed-endpoints`,
        ),
      ),
    );
    const endpoints = lists.flatMap((list) => list.endpoints);
    return { gateway: { ...base, status: 'up', error: null, endpointCount: endpoints.length }, endpoints };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return { gateway: { ...base, status: 'down', error: message, endpointCount: null }, endpoints: null };
  }
};

/**
 * Reads both studio gateways. Only uses routes that list state: none of them starts a dispatcher
 * or counts as activity (main gateway ADR 012). A gateway that is down comes back as `down`.
 */
export const fetchStudioState = async (): Promise<StudioState> => {
  const config = readMainGatewayConfig();
  const [catalog, runtime, exposed, express] = await Promise.all([
    timedAsync('main gateway: projects', undefined, () =>
      fetchMainGateway<{ projects: GatewayCatalogRow[] }>('/api/gateway/catalog', { auth: 'none', timeoutMs: TIMEOUT_MS }),
    ),
    timedAsync('main gateway: services', undefined, () =>
      fetchMainGateway<RuntimeServiceRow[]>('/api/gateway/runtime-services', { auth: 'none', timeoutMs: TIMEOUT_MS }),
    ),
    timedAsync('main gateway: endpoints', undefined, () => fetchExposedCatalog()),
    timedAsync('app-to-app gateway', undefined, () => fetchExpressState()),
  ]);

  const main: SystemMapGateway = {
    id: 'main',
    name: 'Main gateway',
    url: 'error' in config ? null : config.gatewayUrl,
    status: catalog.ok ? 'up' : 'down',
    error: catalog.error ?? exposed.error,
    endpointCount: exposed.ok && exposed.data ? exposed.data.endpoints.length : null,
  };
  return {
    gateways: [main, express.gateway],
    registered: catalog.ok && catalog.data ? catalog.data.projects : null,
    runtimeServices: runtime.ok && runtime.data ? runtime.data : [],
    exposedCatalog: exposed.ok ? exposed.data : null,
    expressEndpoints: express.endpoints,
  };
};
