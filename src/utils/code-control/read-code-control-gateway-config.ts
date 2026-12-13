import { readMainGatewayConfig } from '../main-gateway/read-main-gateway-config';

export type CodeControlGatewayConfig = {
  gatewayUrl: string;
  gatewayProjectId: string;
  gateSecret: string;
};

/**
 * Main gateway settings for reaching Code Control storage from the hub
 * (`MAIN_GATEWAY_URL`, `DISPATCHER_GATE_SECRET`, optional `CODE_CONTROL_GATEWAY_PROJECT_ID`).
 */
export const readCodeControlGatewayConfig = (): CodeControlGatewayConfig | { error: string } => {
  const config = readMainGatewayConfig();
  const gateSecret = 'error' in config ? null : config.gateSecret;
  if ('error' in config || !gateSecret) {
    const missing = ['error' in config && 'MAIN_GATEWAY_URL', !gateSecret && 'DISPATCHER_GATE_SECRET'].filter(Boolean);
    return { error: `Set ${missing.join(' and ')} in luckee-hub-express-server/.env to reach Code Control` };
  }
  return {
    gatewayUrl: config.gatewayUrl,
    gatewayProjectId: process.env.CODE_CONTROL_GATEWAY_PROJECT_ID?.trim() || 'code-control',
    gateSecret,
  };
};
