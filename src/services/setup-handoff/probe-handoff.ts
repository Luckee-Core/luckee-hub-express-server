import type { SetupStageContext, SetupStageProbe } from '../../utils/setup-stages';
import { blockedStageProbe } from '../../utils/setup-stages';
import { readVerifyResult } from '../setup-verify';

/**
 * Probes the `handoff` stage (ADR 040): ready once the last verify passed. Makes no calls; the panel
 * loads the full handoff from GET /api/projects/:id/setup-handoff.
 */
export const probeHandoff = async (ctx: SetupStageContext): Promise<SetupStageProbe> => {
  if (!ctx.entry.repos.some((repo) => repo.role === 'dispatcher')) {
    return { stageId: 'handoff', status: 'ready', summary: 'Not served through the main gateway', checks: [] };
  }
  const verify = readVerifyResult(ctx.projectId);
  if (!verify?.passed) return blockedStageProbe('handoff', 'verify', 'Verify must pass first');
  return { stageId: 'handoff', status: 'ready', summary: 'Ready to call from your laptop', checks: [] };
};
