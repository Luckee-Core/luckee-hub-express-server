/** Main gateway ProjectRegistrationStatus (gateway ADR 018). Rows are kept opaque here. */
export type GatewayProjectRegistration = {
  projectId: string;
  registered: boolean;
  sessionTables: { dispatcher: boolean; storage: boolean; api: boolean };
  registryService: Record<string, unknown> | null;
  gatewayProject: Record<string, unknown> | null;
  drift: string[];
  access: { publicBaseUrl: string | null; allowedClientIps: string[] };
};

/** One row of the main gateway's `GET /api/dispatcher/exposed-catalog` (path already prefixed with `/{projectId}`). */
export type GatewayExposedEndpoint = {
  projectId: string;
  id: string;
  serviceId: string;
  method: string;
  path: string;
  summary: string;
};

export type GatewayExposedCatalog = {
  fetchedAt?: string;
  gatewayPublicBaseUrl?: string;
  endpoints: GatewayExposedEndpoint[];
  errors: { projectId: string; error: string }[];
};
