import { readMainGatewayConfig } from './read-main-gateway-config';

export type MainGatewayAuth = 'none' | 'gate' | 'admin';

export type FetchMainGatewayOptions = {
  auth: MainGatewayAuth;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  timeoutMs?: number;
};

export type MainGatewayResponse<T = unknown> = {
  /** True for a 2xx answer whose envelope (if any) is not `success: false`. */
  ok: boolean;
  /** HTTP status, or null when no response arrived (config, network, timeout). */
  status: number | null;
  /** `data` from a `{ success, data }` envelope, else the parsed body. */
  data: T | null;
  /** Readable error for a failed call. */
  error: string | null;
  /** Raw response text (truncated), for display. */
  text: string;
};

const TEXT_MAX = 20_000;

/**
 * Calls the studio main gateway (ADR 040). `gate` sends `x-dispatcher-gate-secret`, `admin` sends
 * `x-dispatcher-admin-secret`. Never throws: every failure comes back as `ok: false` with an error.
 */
export const fetchMainGateway = async <T = unknown>(
  path: string,
  options: FetchMainGatewayOptions,
): Promise<MainGatewayResponse<T>> => {
  const config = readMainGatewayConfig();
  if ('error' in config) {
    return { ok: false, status: null, data: null, error: config.error, text: '' };
  }
  const headers: Record<string, string> = { accept: 'application/json' };
  if (options.auth === 'gate') {
    if (!config.gateSecret) {
      return { ok: false, status: null, data: null, error: 'Set DISPATCHER_GATE_SECRET in luckee-hub-express-server/.env', text: '' };
    }
    headers['x-dispatcher-gate-secret'] = config.gateSecret;
  }
  if (options.auth === 'admin') {
    if (!config.adminSecret) {
      return { ok: false, status: null, data: null, error: 'Set MAIN_GATEWAY_ADMIN_SECRET in luckee-hub-express-server/.env', text: '' };
    }
    headers['x-dispatcher-admin-secret'] = config.adminSecret;
  }
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(`${config.gatewayUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, status: null, data: null, error: `Main gateway unreachable at ${config.gatewayUrl} (${message})`, text: '' };
  }

  // Parse the whole body, then cut only the display copy: the exposed catalog is larger than TEXT_MAX.
  const body = await response.text();
  const text = body.slice(0, TEXT_MAX);
  let parsed: unknown = null;
  try {
    parsed = body ? JSON.parse(body) : null;
  } catch {
    parsed = null;
  }
  const envelope = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  const isEnvelope = envelope !== null && 'success' in envelope;
  const ok = response.ok && !(isEnvelope && envelope.success === false);
  const data = (isEnvelope ? (envelope.data ?? null) : parsed) as T | null;
  const error = ok
    ? null
    : (typeof envelope?.error === 'string' ? envelope.error : null) ?? `HTTP ${response.status}${text && !envelope ? `: ${text.slice(0, 200)}` : ''}`;
  return { ok, status: response.status, data, error, text };
};
