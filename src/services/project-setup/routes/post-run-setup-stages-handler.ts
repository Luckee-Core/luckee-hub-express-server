import type { Request, Response } from 'express';

import { SETUP_STAGE_IDS } from '../../../utils/setup-stages';
import type { SetupStageId } from '../../../utils/setup-stages';
import { processRunSetupStages } from '../process-run-setup-stages';

/**
 * POST /api/projects/:id/setup-stages/run `{ stages?: SetupStageId[] }` — starts a setup job (ADR 040):
 * every runnable stage, or just the listed ones. 200 `{ jobId }`; poll GET /api/launcher/jobs/:jobId.
 */
export const postRunSetupStagesHandler = async (req: Request, res: Response): Promise<void> => {
  const projectId = String(req.params.id ?? '');
  const raw: unknown = req.body?.stages;
  console.log('📥 [projectSetup.run] Request received', { projectId, stages: raw });
  if (raw !== undefined && (!Array.isArray(raw) || raw.some((id) => !SETUP_STAGE_IDS.includes(id as SetupStageId)))) {
    res.status(400).json({ success: false, error: `stages must be a list of: ${SETUP_STAGE_IDS.join(', ')}` });
    return;
  }
  try {
    const result = await processRunSetupStages(projectId, raw as SetupStageId[] | undefined);
    if ('error' in result) {
      res.status(400).json({ success: false, error: result.error });
      return;
    }
    res.status(200).json({ success: true, data: result });
  } catch (error: unknown) {
    console.error('❌ [projectSetup.run]', error);
    res.status(500).json({ success: false, error: 'Failed to start setup' });
  }
};
