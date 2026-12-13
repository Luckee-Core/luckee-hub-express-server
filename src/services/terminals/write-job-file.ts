import fs from 'fs';
import path from 'path';

import {
  endOperation,
  getCurrentOperation,
  getOperation,
  linkContinuation,
  recordStep,
  startOperation,
} from '../../utils/activity';
import type { TerminalSessionInfo } from './types';

const HUB_TMP = '/tmp/luckee-hub/jobs';

export type SetupJobStepStatus = 'pending' | 'running' | 'done' | 'skipped' | 'failed';

export type SetupJobStep = {
  id: string;
  label: string;
  status: SetupJobStepStatus;
  message?: string;
  /** Setup stage the step belongs to (ADR 040): repos, database, env, gateway, verify. */
  stageId?: string;
};

export type LauncherJobFile = {
  jobId: string;
  projectId: string;
  status: 'running' | 'completed' | 'failed';
  message?: string;
  webUrl?: string;
  sessions?: TerminalSessionInfo[];
  steps?: SetupJobStep[];
  logTail?: string;
  updatedAt: string;
};

type TrackedJob = { opId: string; phase: string; phaseStartMs: number };
const trackedJobs = new Map<string, TrackedJob>();

/**
 * Activity (ADR 037): a launcher job keeps running after its HTTP request returned. The first write opens
 * a background operation that takes over the request's steps; each new message closes the previous phase
 * as a step ("Waiting for Express health..." 41.2s); completed / failed ends the operation.
 */
const trackJobActivity = (job: LauncherJobFile): void => {
  let tracked = trackedJobs.get(job.jobId);
  if (!tracked) {
    if (job.status !== 'running') return;
    const parent = getCurrentOperation();
    const op = startOperation({
      kind: parent?.kind ?? 'start',
      label: `${parent?.label ?? `Job ${job.projectId}`} (background)`,
      projectId: job.projectId,
      trigger: 'job',
      parentId: parent?.id ?? null,
      path: `job ${job.jobId}`,
    });
    if (parent) linkContinuation(parent.id, op.id);
    tracked = { opId: op.id, phase: job.message ?? 'Starting', phaseStartMs: Date.now() };
    trackedJobs.set(job.jobId, tracked);
  }

  const op = getOperation(tracked.opId);
  if (!op) {
    trackedJobs.delete(job.jobId);
    return;
  }

  const message = job.message ?? tracked.phase;
  const finished = job.status !== 'running';
  if (message !== tracked.phase || finished) {
    const now = Date.now();
    recordStep(
      { name: tracked.phase, kind: 'phase', startMs: tracked.phaseStartMs, endMs: now, blocking: false, ok: true },
      op,
    );
    tracked.phase = message;
    tracked.phaseStartMs = now;
  }
  if (finished) {
    endOperation(op, {
      status: job.status === 'completed' ? 'ok' : 'failed',
      error: job.status === 'failed' ? (job.message ?? 'Job failed') : null,
    });
    trackedJobs.delete(job.jobId);
  }
};

/**
 * Write launcher job state to disk for UI polling.
 */
export const writeJobFile = (job: LauncherJobFile): void => {
  trackJobActivity(job);
  fs.mkdirSync(HUB_TMP, { recursive: true });
  const filePath = path.join(HUB_TMP, `${job.jobId}.json`);
  fs.writeFileSync(filePath, JSON.stringify(job));
};
