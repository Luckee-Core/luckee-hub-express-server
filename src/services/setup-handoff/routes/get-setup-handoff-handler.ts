import type { Request, Response } from 'express';

import { resolveStageContext } from '../../../utils/setup-stages';
import { processGetSetupHandoff } from '../process-get-setup-handoff';

/**
 * GET /api/projects/:id/setup-handoff — how to call the project from another device (ADR 040).
 */
export const getSetupHandoffHandler = async (req: Request, res: Response): Promise<void> => {
  const projectId = String(req.params.id ?? '');
  console.log('📥 [setupHandoff.get] Request received', { projectId });
  try {
    const ctx = await resolveStageContext(projectId);
    if (!ctx) {
      res.status(400).json({ success: false, error: 'Project not found in Code Control' });
      return;
    }
    const data = await processGetSetupHandoff(ctx);
    res.status(200).json({ success: true, data });
  } catch (error: unknown) {
    console.error('❌ [setupHandoff.get]', error);
    res.status(500).json({ success: false, error: 'Failed to build the handoff' });
  }
};
