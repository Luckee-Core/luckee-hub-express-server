import type { Request, Response } from 'express';

import { processGetMapLayout } from '../process-get-map-layout';

/** GET /api/system-map/layout — where the user put things, plus their labels, groups and planned lines. */
export const getMapLayoutHandler = (_req: Request, res: Response): void => {
  console.log('📥 [system-map] GET /api/system-map/layout');
  try {
    res.status(200).json({ success: true, data: processGetMapLayout() });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to read the map layout';
    console.error('❌ [system-map] Failed to read the map layout', { message });
    res.status(500).json({ success: false, error: message });
  }
};
