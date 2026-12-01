import { Request, Response } from 'express';

import { processOpenChrome } from '../process-open-chrome';

/**
 * POST /api/launcher/projects/:id/open-chrome — open Chrome for project web URL.
 */
export const openChromeHandler = async (req: Request, res: Response): Promise<void> => {
  const projectId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!projectId) {
    res.status(400).json({ success: false, error: 'Project id required' });
    return;
  }

  console.log('📥 [launcher.openChromeHandler] Request received', { projectId });
  try {
    const result = await processOpenChrome(projectId);
    if (!result.ok) {
      const statusCode = result.reason === 'launch-failed' ? 500 : 400;
      console.log('📤 [launcher.openChromeHandler] Sending response', {
        statusCode,
        reason: result.reason,
      });
      res.status(statusCode).json({ success: false, error: result.error });
      return;
    }

    console.log('✅ [launcher.openChromeHandler] Chrome opened', { projectId, webUrl: result.webUrl });
    console.log('📤 [launcher.openChromeHandler] Sending response', { statusCode: 200 });
    res.status(200).json({ success: true, data: { webUrl: result.webUrl } });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('❌ [launcher.openChromeHandler] Failed to open Chrome', { projectId, message });
    res.status(500).json({ success: false, error: message });
  }
};
