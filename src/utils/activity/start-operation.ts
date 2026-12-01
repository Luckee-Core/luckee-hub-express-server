import { randomUUID } from 'crypto';

import { getCurrentOperation } from './activity-context';
import { addOperation, countRunningOperations, finishOperation, getOperation } from './activity-store';
import type {
  ActivityKind,
  ActivityOperation,
  ActivityStatus,
  ActivityStep,
  ActivityStepKind,
  ActivityTrigger,
} from './types';

/** Steps kept in full per operation; the rest only count toward `stepSummary`. */
const MAX_STEPS_PER_OPERATION = 200;
/** Blocking steps remembered for freeze attribution. */
const RECENT_BLOCKING_WINDOW_MS = 5 * 60 * 1000;

export type BlockingStepRecord = { name: string; startMs: number; endMs: number; opId: string | null };
const recentBlockingSteps: BlockingStepRecord[] = [];

/** Request op id → launcher job op that continues its work after the response was sent. */
const continuations = new Map<string, string>();

export type StartOperationInput = {
  id?: string;
  kind: ActivityKind;
  label: string;
  method?: string;
  path?: string;
  projectId?: string | null;
  trigger?: ActivityTrigger;
  parentId?: string | null;
};

export const startOperation = (input: StartOperationInput): ActivityOperation => {
  const now = Date.now();
  const op: ActivityOperation = {
    id: input.id ?? randomUUID(),
    kind: input.kind,
    label: input.label,
    method: input.method ?? '',
    path: input.path ?? '',
    projectId: input.projectId ?? null,
    trigger: input.trigger ?? 'user',
    parentId: input.parentId ?? null,
    startedAt: new Date(now).toISOString(),
    startedAtMs: now,
    endedAt: null,
    durationMs: null,
    status: 'running',
    httpStatus: null,
    error: null,
    steps: [],
    stepSummary: [],
    stepCount: 0,
    blockingMs: 0,
    maxFreezeMs: 0,
    concurrentOps: countRunningOperations(),
    updatedAtMs: now,
  };
  addOperation(op);
  return op;
};

/**
 * The op a step belongs to: the current context op, or — once that request has ended — the launcher job
 * op that took over its background work.
 */
const resolveTargetOperation = (): ActivityOperation | undefined => {
  let op = getCurrentOperation();
  while (op && op.status !== 'running') {
    const nextId = continuations.get(op.id);
    const next = nextId ? getOperation(nextId) : undefined;
    if (!next) return undefined;
    op = next;
  }
  return op;
};

export type RecordStepInput = {
  name: string;
  kind: ActivityStepKind;
  detail?: string;
  startMs: number;
  endMs: number;
  blocking: boolean;
  ok: boolean;
};

export const recordStep = (input: RecordStepInput, target?: ActivityOperation): void => {
  const durationMs = Math.max(0, input.endMs - input.startMs);
  const op = target ?? resolveTargetOperation();

  if (input.blocking) {
    recentBlockingSteps.push({ name: input.name, startMs: input.startMs, endMs: input.endMs, opId: op?.id ?? null });
    const cutoff = Date.now() - RECENT_BLOCKING_WINDOW_MS;
    while (recentBlockingSteps.length > 0 && recentBlockingSteps[0].endMs < cutoff) recentBlockingSteps.shift();
  }

  if (!op) return;

  op.stepCount += 1;
  if (input.blocking) op.blockingMs += durationMs;
  if (op.steps.length < MAX_STEPS_PER_OPERATION) {
    const step: ActivityStep = {
      name: input.name,
      kind: input.kind,
      detail: input.detail,
      startOffsetMs: Math.max(0, input.startMs - op.startedAtMs),
      durationMs,
      blocking: input.blocking,
      ok: input.ok,
    };
    op.steps.push(step);
  }
  const summary = op.stepSummary.find((entry) => entry.name === input.name && entry.blocking === input.blocking);
  if (summary) {
    summary.count += 1;
    summary.totalMs += durationMs;
    summary.maxMs = Math.max(summary.maxMs, durationMs);
  } else {
    op.stepSummary.push({ name: input.name, count: 1, totalMs: durationMs, maxMs: durationMs, blocking: input.blocking });
  }
  op.updatedAtMs = Date.now();
};

export type EndOperationInput = {
  status?: Exclude<ActivityStatus, 'running'>;
  httpStatus?: number | null;
  error?: string | null;
};

export const endOperation = (op: ActivityOperation, input: EndOperationInput = {}): void => {
  if (op.status !== 'running') return;
  const now = Date.now();
  op.status = input.status ?? 'ok';
  op.httpStatus = input.httpStatus ?? op.httpStatus;
  op.error = input.error ?? op.error;
  op.endedAt = new Date(now).toISOString();
  op.durationMs = now - op.startedAtMs;
  op.updatedAtMs = now;
  op.stepSummary.sort((a, b) => b.totalMs - a.totalMs);
  finishOperation(op);
};

/** Steps recorded under `requestOpId` after its response go to `jobOpId` instead. */
export const linkContinuation = (requestOpId: string, jobOpId: string): void => {
  continuations.set(requestOpId, jobOpId);
  if (continuations.size > 500) {
    const oldest = continuations.keys().next().value;
    if (oldest !== undefined) continuations.delete(oldest);
  }
};

export const listBlockingStepsBetween = (startMs: number, endMs: number): BlockingStepRecord[] =>
  recentBlockingSteps.filter((step) => step.endMs >= startMs && step.startMs <= endMs);
