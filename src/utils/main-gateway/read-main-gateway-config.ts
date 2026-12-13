export type MainGatewayConfig = {
  /** Studio main gateway origin, e.g. http://127.0.0.1:3010 (no trailing slash). */
  gatewayUrl: string;
  /** Main gateway DISPATCHER_GATE_SECRET (gate clients, Code Control, the laptop). */
  gateSecret: string | null;
  /** Main gateway DISPATCHER_INFRA_ADMIN_SECRET, for its admin API (ADR 040). */
  adminSecret: string | null;
};

/**
 * Reads the hub's main gateway settings from its `.env`: `MAIN_GATEWAY_URL`, `DISPATCHER_GATE_SECRET`,
 * `MAIN_GATEWAY_ADMIN_SECRET`. Returns an error naming what is missing when the URL is unset.
 */
export const readMainGatewayConfig = (): MainGatewayConfig | { error: string } => {
  const rawUrl = process.env.MAIN_GATEWAY_URL?.trim();
  if (!rawUrl) {
    return { error: 'Set MAIN_GATEWAY_URL in luckee-hub-express-server/.env' };
  }
  return {
    gatewayUrl: rawUrl.replace(/\/+$/, ''),
    gateSecret: process.env.DISPATCHER_GATE_SECRET?.trim() || null,
    adminSecret: process.env.MAIN_GATEWAY_ADMIN_SECRET?.trim() || null,
  };
};
