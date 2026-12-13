import type { SetupStageCheck, SetupStageContext, SetupStageReporter } from '../../utils/setup-stages';
import type { SetupJobStep } from '../terminals/write-job-file';
import { buildVerifyChecks } from './build-verify-checks';
import { writeVerifyResult } from './verify-result-file';

/** The `verify` stage steps (ADR 040): one per check. */
export const planVerifySteps = (ctx: SetupStageContext): SetupJobStep[] =>
  buildVerifyChecks(ctx).map((check) => ({ id: check.id, label: check.label, status: 'pending' as const, stageId: 'verify' }));

/**
 * Runs every verify check in order and saves the result (ADR 040). All checks run even after a failure,
 * so the report is complete; the stage then fails naming the first failed check.
 */
export const runVerifySteps = async (ctx: SetupStageContext, reporter: SetupStageReporter): Promise<void> => {
  const results: SetupStageCheck[] = [];
  for (const check of buildVerifyChecks(ctx)) {
    reporter.step(check.id, { status: 'running' }, `${check.label}...`);
    let outcome: Omit<SetupStageCheck, 'id' | 'label'>;
    try {
      outcome = await check.run();
    } catch (error: unknown) {
      outcome = { status: 'fail', detail: error instanceof Error ? error.message : 'Check failed' };
    }
    results.push({ id: check.id, label: check.label, ...outcome });
    reporter.step(check.id, {
      status: outcome.status === 'fail' ? 'failed' : outcome.status === 'skipped' ? 'skipped' : 'done',
      message: outcome.detail,
    });
  }
  const failed = results.find((check) => check.status === 'fail');
  writeVerifyResult({ projectId: ctx.projectId, ranAt: new Date().toISOString(), passed: !failed, checks: results });
  if (failed) throw new Error(`${failed.label}: ${failed.detail ?? 'failed'}`);
};
