import path from 'path';

import { mergeProjectConfig, projectHasNextjsRepo, readLocalConfig, readRegistry } from '../../utils/projects';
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
  const hubRoot = path.resolve(__dirname, '../../..');
  const registry = readRegistry(hubRoot);
  const localConfig = readLocalConfig(hubRoot);
  const entry = registry.find((s) => s.id === projectId);
  if (!entry) {
    console.warn('⚠️ [launcher.processOpenChrome] Project not in registry', { projectId });
    return { ok: false, reason: 'not-found', error: 'Project not found' };
  }
  if (!projectHasNextjsRepo(entry)) {
    console.warn('⚠️ [launcher.processOpenChrome] Project has no web repo', { projectId });
    return { ok: false, reason: 'no-web-repo', error: 'Project has no web app' };
  }

  const merged = mergeProjectConfig(entry, localConfig);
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
