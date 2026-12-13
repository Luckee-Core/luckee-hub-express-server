import type { SetupStageCheck, SetupStageId, SetupStageProbe } from './types';

/**
 * Builds a probe from its checks (ADR 040): any `fail` → failed, any `pending` → pending, else ready.
 * `warn` and `skipped` do not hold a stage back.
 */
export const summarizeStageChecks = (
  stageId: SetupStageId,
  checks: SetupStageCheck[],
  summaries: { ready: string; pending: string; failed?: string },
): SetupStageProbe => {
  const failed = checks.find((check) => check.status === 'fail');
  if (failed) {
    return { stageId, status: 'failed', summary: summaries.failed ?? failed.detail ?? failed.label, checks };
  }
  if (checks.some((check) => check.status === 'pending')) {
    return { stageId, status: 'pending', summary: summaries.pending, checks };
  }
  return { stageId, status: 'ready', summary: summaries.ready, checks };
};

/** A probe for a stage that cannot run until `blockedBy` is ready. */
export const blockedStageProbe = (
  stageId: SetupStageId,
  blockedBy: SetupStageId,
  summary: string,
): SetupStageProbe => ({ stageId, status: 'blocked', summary, checks: [], blockedBy });
