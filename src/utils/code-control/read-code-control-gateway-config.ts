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
  const rawUrl = process.env.MAIN_GATEWAY_URL?.trim();
  const gateSecret = process.env.DISPATCHER_GATE_SECRET?.trim();
  const missing = [!rawUrl && 'MAIN_GATEWAY_URL', !gateSecret && 'DISPATCHER_GATE_SECRET'].filter(Boolean);
  if (!rawUrl || !gateSecret) {
    return { error: `Set ${missing.join(' and ')} in luckee-hub-express-server/.env to reach Code Control` };
  }
  return {
    gatewayUrl: rawUrl.replace(/\/+$/, ''),
    gatewayProjectId: process.env.CODE_CONTROL_GATEWAY_PROJECT_ID?.trim() || 'code-control',
    gateSecret,
  };
};
