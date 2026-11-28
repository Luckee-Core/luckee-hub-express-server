import { readCodeControlGatewayConfig } from './read-code-control-gateway-config';

const INVOKE_PATH = '/api/storage/v1/invoke';
const TIMEOUT_MS = 20_000;

type InvokeEnvelope<T> = {
  success?: boolean;
  data?: T;
  error?: string;
};

/**
 * Runs a named Code Control storage operation through the main gateway. Throws on any failure.
 */
export const invokeCodeControlOperation = async <T>(
  operation: string,
  args: unknown[] = [],
): Promise<T> => {
  const config = readCodeControlGatewayConfig();
  if ('error' in config) {
    throw new Error(config.error);
  }

  const url = `${config.gatewayUrl}/${config.gatewayProjectId}${INVOKE_PATH}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-dispatcher-gate-secret': config.gateSecret,
      },
      body: JSON.stringify({ operation, args }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Code Control unreachable through the gateway at ${config.gatewayUrl} (${message})`);
  }

  const text = await response.text();
  let body: InvokeEnvelope<T>;
  try {
    body = JSON.parse(text) as InvokeEnvelope<T>;
  } catch {
    throw new Error(`Code Control returned non-JSON (HTTP ${response.status}): ${text.slice(0, 200)}`);
  }
  if (!response.ok || body.success !== true) {
    throw new Error(body.error ?? `Code Control ${operation} failed (HTTP ${response.status})`);
  }
  return body.data as T;
};
