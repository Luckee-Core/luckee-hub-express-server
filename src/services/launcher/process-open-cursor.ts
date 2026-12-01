import path from 'path';

import {
  ensureProjectWorkspaceFile,
  mergeProjectConfig,
  readLocalConfig,
  readRegistry,
  writeLocalConfig,
} from '../../utils/projects';
import { openCursorWorkspace } from '../../utils/launcher';

export type OpenCursorResult =
  | { ok: true; workspaceFile: string; createdWorkspace: boolean }
  | { ok: false; reason: 'not-found' | 'not-configured' | 'no-repo-dirs' | 'launch-failed'; error: string };

/**
 * Open Cursor workspace for a project (no server start).
 * Creates the `.code-workspace` file first when none exists.
 */
export const processOpenCursor = (projectId: string): OpenCursorResult => {
  const hubRoot = path.resolve(__dirname, '../../..');
  const registry = readRegistry(hubRoot);
  const localConfig = readLocalConfig(hubRoot);
  const entry = registry.find((s) => s.id === projectId);
  if (!entry) {
    console.warn('⚠️ [launcher.processOpenCursor] Project not in registry', { projectId });
    return { ok: false, reason: 'not-found', error: 'Project not found' };
  }

  const merged = mergeProjectConfig(entry, localConfig);
  const local = merged?.local;
  if (!merged || !local) {
    console.warn('⚠️ [launcher.processOpenCursor] Project has no local config', { projectId });
    return { ok: false, reason: 'not-configured', error: 'Project not set up locally' };
  }

  console.log('🔍 [launcher.processOpenCursor] Resolved workspace', {
    projectId,
    workspaceFile: merged.workspaceFile ?? null,
  });

  const ensured = ensureProjectWorkspaceFile(projectId, local, merged.workspaceFile);
  if (ensured.status === 'no-repo-dirs') {
    return {
      ok: false,
      reason: 'no-repo-dirs',
      error: 'No workspace and no repo folders on disk to build one from',
    };
  }

  const createdWorkspace = ensured.status === 'created';
  if (local.workspaceFile !== ensured.workspaceFile) {
    console.log('🔄 [launcher.processOpenCursor] Saving workspaceFile to hub.local.json', {
      projectId,
      workspaceFile: ensured.workspaceFile,
    });
    writeLocalConfig(hubRoot, {
      ...localConfig,
      projects: {
        ...localConfig.projects,
        [projectId]: { ...local, workspaceFile: ensured.workspaceFile },
      },
    });
  }

  console.log('🚀 [launcher.processOpenCursor] Launching Cursor', {
    projectId,
    workspaceFile: ensured.workspaceFile,
    createdWorkspace,
  });
  const launched = openCursorWorkspace(ensured.workspaceFile, merged.cursorBin, merged.cursorOpenFlags);
  if (!launched) {
    console.error('❌ [launcher.processOpenCursor] Cursor failed to launch', {
      projectId,
      workspaceFile: ensured.workspaceFile,
    });
    return { ok: false, reason: 'launch-failed', error: 'Cursor failed to launch' };
  }

  return { ok: true, workspaceFile: ensured.workspaceFile, createdWorkspace };
};
