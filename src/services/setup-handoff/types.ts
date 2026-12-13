/** What the handoff panel shows: how to call this project from another device (ADR 040). No secret values. */
export type SetupHandoff = {
  projectId: string;
  /** True once the last verify run passed. */
  verified: boolean;
  /** Studio main gateway as the laptop reaches it, e.g. http://10.0.0.28:3010. */
  baseUrl: string | null;
  /** `/{projectId}/api/...` */
  urlPattern: string;
  header: 'x-dispatcher-gate-secret';
  /** Where the header value lives; the value itself is never sent to the browser. */
  secretSource: string;
  endpoints: { id: string; method: string; path: string; summary: string }[];
  sampleCurls: string[];
  /** DISPATCHER_ALLOWED_CLIENT_IPS on the gateway (empty = every IP allowed). */
  allowedClientIps: string[];
  warnings: string[];
};

/** Body of POST /api/projects/:id/setup-handoff/try. */
export type HandoffTryInput = {
  method: string;
  /** Concrete path as the laptop would call it, starting with `/{projectId}/`. */
  path: string;
  body?: unknown;
};

export type HandoffTryResult = {
  ok: boolean;
  status: number | null;
  error: string | null;
  /** Response text (truncated). */
  body: string;
};
