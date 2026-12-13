import type { Request, Response } from 'express';

import { processProbeSetupStages } from '../process-probe-setup-stages';

/**
 * GET /api/projects/:id/setup-stages — every stage's probe (ADR 040). `?stage=` limits it to one.
 */
export const getSetupStagesHandler = async (req: Request, res: Response): Promise<void> => {
  const projectId = String(req.params.id ?? '');
  const stageId = typeof req.query.stage === 'string' ? req.query.stage : undefined;
  console.log('📥 [projectSetup.getStages] Request received', { projectId, stageId });
  try {
    const result = await processProbeSetupStages(projectId, stageId);
    if ('error' in result) {
      res.status(400).json({ success: false, error: result.error });
      return;
    }
    res.status(200).json({ success: true, data: result });
  } catch (error: unknown) {
    console.error('❌ [projectSetup.getStages]', error);
    res.status(500).json({ success: false, error: 'Failed to probe setup stages' });
  }
};
