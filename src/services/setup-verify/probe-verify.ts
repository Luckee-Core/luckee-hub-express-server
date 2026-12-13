import type { SetupStageContext, SetupStageProbe } from '../../utils/setup-stages';
import { summarizeStageChecks } from '../../utils/setup-stages';
import { readVerifyResult } from './verify-result-file';

/**
 * Probes the `verify` stage (ADR 040) from the last saved run; it makes no calls itself, so the
 * detail page stays fast. Run the stage to check again.
 */
export const probeVerify = async (ctx: SetupStageContext): Promise<SetupStageProbe> => {
  const last = readVerifyResult(ctx.projectId);
  if (!last) {
    return { stageId: 'verify', status: 'pending', summary: 'Not verified yet', checks: [] };
  }
  const probe = summarizeStageChecks('verify', last.checks, {
    ready: `All checks passed ${new Date(last.ranAt).toLocaleString()}`,
    pending: 'Some checks have not run',
  });
  return probe;
};
