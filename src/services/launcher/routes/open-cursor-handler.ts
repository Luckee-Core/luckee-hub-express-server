import { Request, Response } from 'express';

import { processOpenCursor } from '../process-open-cursor';

/**
 * POST /api/launcher/projects/:id/open-cursor — open Cursor workspace.
 */
export const openCursorHandler = async (req: Request, res: Response): Promise<void> => {
  const projectId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!projectId) {
    res.status(400).json({ success: false, error: 'Project id required' });
    return;
  }

  console.log('📥 [launcher.openCursorHandler] Request received', { projectId });
  try {
    const result = await processOpenCursor(projectId);
    if (!result.ok) {
      const statusCode = result.reason === 'launch-failed' ? 500 : 400;
      console.log('📤 [launcher.openCursorHandler] Sending response', {
        statusCode,
        reason: result.reason,
      });
      res.status(statusCode).json({ success: false, error: result.error });
      return;
    }

    console.log('✅ [launcher.openCursorHandler] Cursor opened', {
      projectId,
      workspaceFile: result.workspaceFile,
      createdWorkspace: result.createdWorkspace,
    });
    console.log('📤 [launcher.openCursorHandler] Sending response', { statusCode: 200 });
    res.status(200).json({
      success: true,
      data: { workspaceFile: result.workspaceFile, createdWorkspace: result.createdWorkspace },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('❌ [launcher.openCursorHandler] Failed to open Cursor', { projectId, message });
    res.status(500).json({ success: false, error: message });
  }
};
