import type { Request, Response } from 'express';

import { processAddCodeControlSystemToHub } from '../process-add-code-control-system-to-hub';

/**
 * POST /api/code-control/software-systems/:id/add — show this Code Control system in the hub.
 */
export const addCodeControlSystemHandler = async (req: Request, res: Response): Promise<void> => {
  const softwareSystemId = req.params.id;
  console.log('📥 [codeControlCatalog.addCodeControlSystemHandler] Request received', { softwareSystemId });
  if (!softwareSystemId || Array.isArray(softwareSystemId)) {
    res.status(400).json({ success: false, error: 'Invalid software system id' });
    return;
  }
  try {
    const result = await processAddCodeControlSystemToHub(softwareSystemId);
    switch (result.kind) {
      case 'not_found':
        res.status(404).json({ success: false, error: 'Software system not found or inactive' });
        return;
      case 'invalid':
        res.status(400).json({ success: false, error: result.error });
        return;
      case 'already_in_hub':
      case 'added':
        console.log('✅ [codeControlCatalog.addCodeControlSystemHandler] Done', result);
        res.status(200).json({
          success: true,
          data: { hubProjectId: result.hubProjectId, alreadyInHub: result.kind === 'already_in_hub' },
        });
        return;
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to add Code Control system';
    console.error('❌ [codeControlCatalog.addCodeControlSystemHandler] Failed', { message });
    res.status(500).json({ success: false, error: message });
  }
};
