import { fetchExposedCatalog, fetchProjectRegistration, readMainGatewayConfig } from '../../utils/main-gateway';
import type { SetupStageContext } from '../../utils/setup-stages';
import { readVerifyResult } from '../setup-verify';
import type { SetupHandoff } from './types';

const isLoopback = (url: string): boolean => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(url);

/**
 * Builds the laptop handoff for a project (ADR 040): base URL, header, endpoint list and sample curls,
 * from the main gateway's registration status and exposed catalog. Never includes secret values.
 */
export const processGetSetupHandoff = async (ctx: SetupStageContext): Promise<SetupHandoff> => {
  const p = ctx.projectId;
  const [registration, catalog] = await Promise.all([fetchProjectRegistration(p), fetchExposedCatalog()]);
  const config = readMainGatewayConfig();
  const warnings: string[] = [];

  const baseUrl =
    registration.data?.access.publicBaseUrl ??
    catalog.data?.gatewayPublicBaseUrl ??
    ('error' in config ? null : config.gatewayUrl);
  if (!registration.ok) warnings.push(`Could not read the registration: ${registration.error ?? 'main gateway unavailable'}`);
  if (!catalog.ok) warnings.push(`Could not read the exposed catalog: ${catalog.error ?? 'main gateway unavailable'}`);
  if (baseUrl && isLoopback(baseUrl)) {
    warnings.push('The gateway URL is loopback only. Set DISPATCHER_PUBLIC_BASE_URL in the gateway .env to the studio LAN address.');
  }

  const allowedClientIps = registration.data?.access.allowedClientIps ?? [];
  if (allowedClientIps.length > 0) {
    warnings.push(
      `The gateway only accepts these IPs: ${allowedClientIps.join(', ')}. If your laptop is not one of them, add it to DISPATCHER_ALLOWED_CLIENT_IPS in the gateway .env and restart the gateway.`,
    );
  }

  const endpoints = (catalog.data?.endpoints ?? [])
    .filter((endpoint) => endpoint.projectId === p)
    .map((endpoint) => ({ id: endpoint.id, method: endpoint.method, path: endpoint.path, summary: endpoint.summary }));

  const verify = readVerifyResult(p);
  const verified = Boolean(verify?.passed);
  if (!verified) warnings.push('Verify has not passed yet: run the Verify stage before calling from the laptop.');

  const base = baseUrl ?? 'http://<studio>:3010';
  const header = '-H "x-dispatcher-gate-secret: $DISPATCHER_GATE_SECRET"';
  // Read-only samples only: a copied POST could create rows.
  const storageHealth = endpoints.find((endpoint) => endpoint.method === 'GET' && endpoint.path.endsWith('/api/storage/health'));
  const apiRead = endpoints.find(
    (endpoint) => endpoint.method === 'GET' && !endpoint.path.includes('/api/storage/') && !endpoint.path.includes(':'),
  );
  const sampleCurls = [storageHealth, apiRead]
    .filter((endpoint): endpoint is NonNullable<typeof endpoint> => Boolean(endpoint))
    .map((endpoint) => `curl -sS ${header} ${base}${endpoint.path}`);

  return {
    projectId: p,
    verified,
    baseUrl,
    urlPattern: `/${p}/api/...`,
    header: 'x-dispatcher-gate-secret',
    secretSource: 'The main gateway DISPATCHER_GATE_SECRET (the same value as DISPATCHER_GATE_SECRET in luckee-hub-express-server/.env)',
    endpoints,
    sampleCurls,
    allowedClientIps,
    warnings,
  };
};
