import path from 'path';

import { projectHasNextjsRepo, resolveProjectForHub } from '../../utils/projects';
import { openInChrome, resolveProjectWebUrl } from '../../utils/launcher';

export type OpenChromeResult =
  | { ok: true; webUrl: string }
  | {
      ok: false;
      reason: 'not-found' | 'no-web-repo' | 'not-configured' | 'not-running' | 'launch-failed';
      error: string;
    };

/**
 * Open Chrome for a project's web URL (no server start).
 */
export const processOpenChrome = async (projectId: string): Promise<OpenChromeResult> => {
  const resolved = await resolveProjectForHub(projectId);
  if (!resolved) {
    return { ok: false, reason: 'not-found', error: 'Project not found' };
  }
  const entry = resolved.entry;
  if (!projectHasNextjsRepo(entry)) {
    console.warn('⚠️ [launcher.processOpenChrome] Project has no web repo', { projectId });
    return { ok: false, reason: 'no-web-repo', error: 'Project has no web app' };
  }

  const merged = resolved.merged;
  if (!merged) {
    console.warn('⚠️ [launcher.processOpenChrome] Project has no local config', { projectId });
    return { ok: false, reason: 'not-configured', error: 'Project not set up locally' };
  }

  const webUrl = await resolveProjectWebUrl(
    projectId,
    merged.webPortStart,
    merged.registry.webOpenPath,
    merged.webDir,
  );
  console.log('🔍 [launcher.processOpenChrome] Resolved web URL', {
    projectId,
    webPortStart: merged.webPortStart,
    webUrl: webUrl ?? null,
  });
  if (!webUrl) {
    return { ok: false, reason: 'not-running', error: 'Web server is not running — run the project first' };
  }

  if (!openInChrome(webUrl)) {
    return { ok: false, reason: 'launch-failed', error: 'Chrome failed to launch' };
  }
  return { ok: true, webUrl };
};
