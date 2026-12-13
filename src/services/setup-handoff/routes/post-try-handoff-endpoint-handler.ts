import type { Request, Response } from 'express';

import { processTryHandoffEndpoint } from '../process-try-handoff-endpoint';

/**
 * POST /api/projects/:id/setup-handoff/try `{ method, path, body? }` — one opt-in call through the main
 * gateway (ADR 040). 200 `{ ok, status, error, body }` whatever the target answered; 400 when the
 * path is not an exposed endpoint of the project.
 */
export const postTryHandoffEndpointHandler = async (req: Request, res: Response): Promise<void> => {
  const projectId = String(req.params.id ?? '');
  const method = typeof req.body?.method === 'string' ? req.body.method : '';
  const path = typeof req.body?.path === 'string' ? req.body.path.trim() : '';
  console.log('📥 [setupHandoff.try] Request received', { projectId, method, path });
  if (!method || !path) {
    res.status(400).json({ success: false, error: 'method and path are required' });
    return;
  }
  try {
    const result = await processTryHandoffEndpoint(projectId, { method, path, body: req.body?.body });
    if ('error' in result && !('status' in result)) {
      res.status(400).json({ success: false, error: result.error });
      return;
    }
    res.status(200).json({ success: true, data: result });
  } catch (error: unknown) {
    console.error('❌ [setupHandoff.try]', error);
    res.status(500).json({ success: false, error: 'Failed to call the endpoint' });
  }
};
