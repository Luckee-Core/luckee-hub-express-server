import { fetchExposedCatalog, fetchMainGateway } from '../../utils/main-gateway';
import type { HandoffTryInput, HandoffTryResult } from './types';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
type Method = (typeof METHODS)[number];

/** `/p/api/things/:id` → matches `/p/api/things/abc` (one non-empty segment per param, like the gateway). */
const matchesPattern = (pattern: string, path: string): boolean => {
  const a = pattern.split('/');
  const b = path.split('/');
  return a.length === b.length && a.every((part, i) => (part.startsWith(':') ? b[i].length > 0 : part === b[i]));
};

/**
 * Sends one opt-in call through the main gateway, exactly as the laptop would (ADR 040). Only paths the
 * project exposes are allowed. This can change data (e.g. a POST): the person chooses to send it.
 */
export const processTryHandoffEndpoint = async (
  projectId: string,
  input: HandoffTryInput,
): Promise<HandoffTryResult | { error: string }> => {
  const method = input.method.toUpperCase() as Method;
  if (!METHODS.includes(method)) return { error: 'Unsupported method' };
  if (!input.path.startsWith(`/${projectId}/`) || input.path.includes('..')) {
    return { error: `Path must start with /${projectId}/` };
  }
  const catalog = await fetchExposedCatalog();
  if (!catalog.ok) return { error: catalog.error ?? 'Exposed catalog unavailable' };
  const exposed = (catalog.data?.endpoints ?? []).some(
    (endpoint) => endpoint.projectId === projectId && endpoint.method === method && matchesPattern(endpoint.path, input.path.split('?')[0]),
  );
  if (!exposed) return { error: `${method} ${input.path} is not an exposed endpoint of ${projectId}` };

  console.log('🚀 [setupHandoff.try] Calling through the main gateway', { projectId, method, path: input.path });
  const response = await fetchMainGateway(input.path, {
    auth: 'gate',
    method,
    body: method === 'GET' || method === 'DELETE' ? undefined : (input.body ?? {}),
    timeoutMs: 150_000,
  });
  return { ok: response.ok, status: response.status, error: response.error, body: response.text };
};
