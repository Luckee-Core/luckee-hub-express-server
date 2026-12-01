/** What the hub was doing (ADR 037). */
export type ActivityKind =
  | 'load-servers'
  | 'check-server'
  | 'terminal-sync'
  | 'terminal-list'
  | 'terminal-kill'
  | 'start'
  | 'stop'
  | 'restart'
  | 'start-storage'
  | 'stop-storage'
  | 'launch'
  | 'setup'
  | 'job-status'
  | 'metrics'
  | 'import'
  | 'config'
  | 'open-app'
  | 'other';

/** Who asked: your click, the first page load, a background poll, or a launcher job continuing on its own. */
export type ActivityTrigger = 'user' | 'page-load' | 'poll' | 'job';

export type ActivityStatus = 'running' | 'ok' | 'failed';

export type ActivityStepKind = 'exec' | 'http' | 'wait' | 'phase';

/** One timed unit of work inside an operation (a command, an HTTP probe, a job phase). */
export type ActivityStep = {
  name: string;
  kind: ActivityStepKind;
  detail?: string;
  /** ms after the operation started */
  startOffsetMs: number;
  durationMs: number;
  /** Ran synchronously: the hub answered nothing else meanwhile. */
  blocking: boolean;
  ok: boolean;
};

/** Every step of one name, aggregated (operations keep only their first steps in full). */
export type ActivityStepSummary = {
  name: string;
  count: number;
  totalMs: number;
  maxMs: number;
  blocking: boolean;
};

export type ActivityOperation = {
  id: string;
  kind: ActivityKind;
  label: string;
  method: string;
  path: string;
  projectId: string | null;
  trigger: ActivityTrigger;
  /** Launcher job ops point at the request op that started them. */
  parentId: string | null;
  startedAt: string;
  startedAtMs: number;
  endedAt: string | null;
  durationMs: number | null;
  status: ActivityStatus;
  httpStatus: number | null;
  error: string | null;
  steps: ActivityStep[];
  stepSummary: ActivityStepSummary[];
  stepCount: number;
  /** Sum of blocking step time. */
  blockingMs: number;
  /** Longest hub freeze that overlapped this operation. */
  maxFreezeMs: number;
  /** Other operations still running when this one started. */
  concurrentOps: number;
  /** Bumped on every change; the Activity page asks for ops changed since its last poll. */
  updatedAtMs: number;
};

/** A stretch where the hub's event loop could not run (it answered no request). */
export type ActivityFreeze = {
  id: string;
  at: string;
  atMs: number;
  durationMs: number;
  opIds: string[];
  /** e.g. "lsof ×412 (20.6s)" — blocking steps that overlapped the freeze. */
  cause: string | null;
};
