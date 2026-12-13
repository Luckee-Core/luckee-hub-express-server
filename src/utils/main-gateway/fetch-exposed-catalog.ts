import { fetchMainGateway } from './fetch-main-gateway';
import type { MainGatewayResponse } from './fetch-main-gateway';
import type { GatewayExposedCatalog } from './types';

/** The main gateway's exposed catalog for gate clients (`GET /api/dispatcher/exposed-catalog`, gate secret). */
export const fetchExposedCatalog = (): Promise<MainGatewayResponse<GatewayExposedCatalog>> =>
  fetchMainGateway<GatewayExposedCatalog>('/api/dispatcher/exposed-catalog', { auth: 'gate' });
