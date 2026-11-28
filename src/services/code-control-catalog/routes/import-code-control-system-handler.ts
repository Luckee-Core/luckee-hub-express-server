import type { Request, Response } from 'express';

import { processImportCodeControlSystem } from '../process-import-code-control-system';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/code-control/software-systems/:id/import — add or refresh a hub project from Code Control.
 */
export const importCodeControlSystemHandler = async (req: Request, res: Response): Promise<void> => {
  const softwareSystemId = String(req.params.id ?? '');
  console.log('📥 [codeControlCatalog.importCodeControlSystemHandler] Request received', { softwareSystemId });
  if (!UUID.test(softwareSystemId)) {
    res.status(400).json({ success: false, error: 'id must be a Code Control software system uuid' });
    return;
  }
  try {
    const result = await processImportCodeControlSystem(softwareSystemId);
    if ('error' in result) {
      res.status(400).json({ success: false, error: result.error });
      return;
    }
    console.log('✅ [codeControlCatalog.importCodeControlSystemHandler] Imported', result);
    res.status(200).json({ success: true, data: result });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to import from Code Control';
    console.error('❌ [codeControlCatalog.importCodeControlSystemHandler] Failed', { message });
    res.status(500).json({ success: false, error: message });
  }
};
