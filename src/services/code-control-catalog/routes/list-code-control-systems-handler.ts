import type { Request, Response } from 'express';

import { processListCodeControlSystems } from '../process-list-code-control-systems';

/**
 * GET /api/code-control/software-systems — Code Control systems, flagged when already in the hub.
 */
export const listCodeControlSystemsHandler = async (_req: Request, res: Response): Promise<void> => {
  console.log('📥 [codeControlCatalog.listCodeControlSystemsHandler] Request received');
  try {
    const items = await processListCodeControlSystems();
    console.log('✅ [codeControlCatalog.listCodeControlSystemsHandler] Listed', { count: items.length });
    res.status(200).json({ success: true, data: items });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to list Code Control systems';
    console.error('❌ [codeControlCatalog.listCodeControlSystemsHandler] Failed', { message });
    res.status(500).json({ success: false, error: message });
  }
};
