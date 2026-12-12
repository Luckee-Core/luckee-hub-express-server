import { Request, Response } from 'express';

import { processCloseRepoDevServer, processRunRepoDevServer } from '../process-repo-dev-server';

const readParams = (req: Request): { projectId: string; repoName: string } => {
  const first = (value: string | string[] | undefined): string =>
    (Array.isArray(value) ? value[0] : value) ?? '';
  return { projectId: first(req.params.id), repoName: first(req.params.repoName) };
};

/**
 * POST /api/launcher/projects/:id/repos/:repoName/run — start a console, dispatcher,
 * dispatcher-web or mobile repo in a hub terminal.
 */
export const runRepoDevServerHandler = async (req: Request, res: Response): Promise<void> => {
  const { projectId, repoName } = readParams(req);
  console.log('📥 [launcher.runRepoDevServerHandler] Request received', { projectId, repoName });
  if (!projectId || !repoName) {
    res.status(400).json({ success: false, error: 'Project id and repo name are required' });
    return;
  }
  try {
    const result = await processRunRepoDevServer(projectId, repoName);
    if ('error' in result) {
      console.log('📤 [launcher.runRepoDevServerHandler] Sending response', { statusCode: result.status });
      res.status(result.status).json({ success: false, error: result.error });
      return;
    }
    console.log('📤 [launcher.runRepoDevServerHandler] Sending response', { statusCode: 200 });
    res.status(200).json({ success: true, data: result });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('❌ [launcher.runRepoDevServerHandler] Failed', { projectId, repoName, message });
    res.status(500).json({ success: false, error: message });
  }
};

/**
 * POST /api/launcher/projects/:id/repos/:repoName/close — stop that repo's dev server.
 */
export const closeRepoDevServerHandler = async (req: Request, res: Response): Promise<void> => {
  const { projectId, repoName } = readParams(req);
  console.log('📥 [launcher.closeRepoDevServerHandler] Request received', { projectId, repoName });
  if (!projectId || !repoName) {
    res.status(400).json({ success: false, error: 'Project id and repo name are required' });
    return;
  }
  try {
    const result = await processCloseRepoDevServer(projectId, repoName);
    if ('error' in result) {
      console.log('📤 [launcher.closeRepoDevServerHandler] Sending response', { statusCode: result.status });
      res.status(result.status).json({ success: false, error: result.error });
      return;
    }
    console.log('📤 [launcher.closeRepoDevServerHandler] Sending response', { statusCode: 200 });
    res.status(200).json({ success: true, data: result });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('❌ [launcher.closeRepoDevServerHandler] Failed', { projectId, repoName, message });
    res.status(500).json({ success: false, error: message });
  }
};
