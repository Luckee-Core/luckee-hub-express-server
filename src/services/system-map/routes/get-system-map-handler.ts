import type { Request, Response } from 'express';

import { processGetSystemMap } from '../process-get-system-map';

/**
 * GET /api/system-map — read-only: never starts a service and never returns secrets.
 */
export const getSystemMapHandler = async (_req: Request, res: Response): Promise<void> => {
  console.log('📥 [system-map] GET /api/system-map');
  try {
    const data = await processGetSystemMap();
    console.log('📤 [system-map] 200', { projects: data.projects.length, links: data.links.length });
    res.status(200).json({ success: true, data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to build the system map';
    console.error('❌ [system-map] Failed to build the system map', { message });
    res.status(500).json({ success: false, error: message });
  }
};
