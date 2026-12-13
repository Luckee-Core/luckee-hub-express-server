import { resolveStageContext } from '../../utils/setup-stages';
import type { SetupStageDefinition, SetupStageProbe } from '../../utils/setup-stages';
import { SETUP_STAGES } from './stages';

const safeProbe = async (stage: SetupStageDefinition, ctx: NonNullable<Awaited<ReturnType<typeof resolveStageContext>>>): Promise<SetupStageProbe> => {
  try {
    return await stage.probe(ctx);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Probe failed';
    console.error('❌ [projectSetup.probe]', { stageId: stage.id, message });
    return { stageId: stage.id, status: 'failed', summary: message, checks: [] };
  }
};

/**
 * Probes setup stages for a project (ADR 040): all of them in parallel, or one when `stageId` is given.
 * A probe that throws is reported as `failed` rather than failing the whole call.
 */
export const processProbeSetupStages = async (
  projectId: string,
  stageId?: string,
): Promise<{ stages: SetupStageProbe[] } | { error: string }> => {
  const stages = stageId ? SETUP_STAGES.filter((stage) => stage.id === stageId) : SETUP_STAGES;
  if (stages.length === 0) return { error: `Unknown setup stage: ${stageId}` };
  const ctx = await resolveStageContext(projectId);
  if (!ctx) return { error: 'Project not found in Code Control' };
  return { stages: await Promise.all(stages.map((stage) => safeProbe(stage, ctx))) };
};
