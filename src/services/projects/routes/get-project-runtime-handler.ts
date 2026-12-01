import type { Request, Response } from 'express';

import { processProjectRuntime } from '../process-project-runtime';

/**
 * GET /api/projects/:id/runtime — live running status for one project.
 */
export const getProjectRuntimeHandler = async (req: Request, res: Response): Promise<void> => {
  const projectId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!projectId) {
    res.status(400).json({ success: false, error: 'Project id required' });
    return;
  }

  console.log('📥 [projects.getProjectRuntimeHandler] Request received', { projectId });
  try {
    const project = await processProjectRuntime(projectId);
    if (!project) {
      console.log('📤 [projects.getProjectRuntimeHandler] Sending response', { statusCode: 404 });
      res.status(404).json({ success: false, error: 'Project not found' });
      return;
    }
    console.log('📤 [projects.getProjectRuntimeHandler] Sending response', {
      statusCode: 200,
      projectId,
      hookStatus: project.hookStatus,
    });
    res.status(200).json({ success: true, data: { project } });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to probe project';
    console.error('❌ [projects.getProjectRuntimeHandler] Probe failed', { projectId, message });
    res.status(500).json({ success: false, error: message });
  }
};
