import { findActiveProjectJob, resolveStageContext, startSetupJob } from '../../utils/setup-stages';
import type { SetupStageId } from '../../utils/setup-stages';
import { RUNNABLE_SETUP_STAGES } from './stages';

/**
 * Starts a setup job that runs the given stages in order, or all runnable stages (ADR 040). Each stage
 * gets a fresh context (earlier stages write paths and .env files) and the job stops at the first
 * failure. Returns the running setup job instead when one is active; refuses while a launch runs.
 */
export const processRunSetupStages = async (
  projectId: string,
  stageIds?: SetupStageId[],
): Promise<{ jobId: string } | { error: string }> => {
  const stages = stageIds ? RUNNABLE_SETUP_STAGES.filter((stage) => stageIds.includes(stage.id)) : RUNNABLE_SETUP_STAGES;
  if (stages.length === 0) return { error: `No runnable setup stage in: ${stageIds?.join(', ')}` };

  const ctx = await resolveStageContext(projectId);
  if (!ctx) return { error: 'Project not found in Code Control' };

  const active = findActiveProjectJob(ctx.projectId);
  if (active?.kind === 'setup') return { jobId: active.jobId };
  if (active?.kind === 'launch') return { error: 'The project is starting; try Setup again when it has started' };

  const label = stages.length === RUNNABLE_SETUP_STAGES.length ? 'all' : stages.map((stage) => stage.id).join('-');
  const steps = stages.flatMap((stage) => stage.planSteps?.(ctx) ?? []);

  return startSetupJob({
    projectId: ctx.projectId,
    kind: label,
    steps,
    startMessage: `Starting ${stages.map((stage) => stage.label).join(', ')}...`,
    doneMessage:
      stages.some((stage) => stage.id === 'verify')
        ? 'Setup complete. Open the Setup tab for how to call it from your laptop.'
        : 'Setup stage complete',
    work: async (reporter) => {
      for (const stage of stages) {
        const fresh = await resolveStageContext(ctx.projectId);
        if (!fresh) throw new Error('Project not found in Code Control');
        reporter.log(`🚀 [projectSetup] Stage ${stage.id} started`);
        await stage.run?.(fresh, reporter);
        reporter.log(`✅ [projectSetup] Stage ${stage.id} finished`);
      }
    },
  });
};
