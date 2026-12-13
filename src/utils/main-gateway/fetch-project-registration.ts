import { fetchMainGateway } from './fetch-main-gateway';
import type { MainGatewayResponse } from './fetch-main-gateway';
import type { GatewayProjectRegistration } from './types';

/**
 * Reads a project's registration from the main gateway (`GET /api/dispatcher/project-registrations/:id`,
 * gateway ADR 018, infra admin). A 404 means the gateway predates that API.
 */
export const fetchProjectRegistration = (projectId: string): Promise<MainGatewayResponse<GatewayProjectRegistration>> =>
  fetchMainGateway<GatewayProjectRegistration>(`/api/dispatcher/project-registrations/${encodeURIComponent(projectId)}`, {
    auth: 'admin',
  });

/** Readable reason for a failed registration call. */
export const describeRegistrationError = (response: MainGatewayResponse<unknown>): string => {
  if (response.status === 404) {
    return 'The main gateway has no project registration API yet: update it (gateway ADR 018) and restart it';
  }
  if (response.status === 401) {
    return 'The main gateway rejected MAIN_GATEWAY_ADMIN_SECRET: copy DISPATCHER_INFRA_ADMIN_SECRET from the gateway .env';
  }
  return response.error ?? 'Main gateway call failed';
};
