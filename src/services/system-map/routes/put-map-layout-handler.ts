import type { Request, Response } from 'express';

import { processPutMapLayout } from '../process-put-map-layout';

/** PUT /api/system-map/layout — replaces the whole saved arrangement. */
export const putMapLayoutHandler = (req: Request, res: Response): void => {
  console.log('📥 [system-map] PUT /api/system-map/layout');
  try {
    const result = processPutMapLayout(req.body);
    if ('error' in result) {
      res.status(400).json({ success: false, error: result.error });
      return;
    }
    console.log('📤 [system-map] 200 layout saved');
    res.status(200).json({ success: true, data: result.layout });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to save the map layout';
    console.error('❌ [system-map] Failed to save the map layout', { message });
    res.status(500).json({ success: false, error: message });
  }
};
