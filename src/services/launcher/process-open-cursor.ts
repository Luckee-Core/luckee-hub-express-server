import path from 'path';

import {
  ensureProjectWorkspaceFile,
  resolveProjectForHub,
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
export const processOpenCursor = async (projectId: string): Promise<OpenCursorResult> => {
  const hubRoot = path.resolve(__dirname, '../../..');
  const resolved = await resolveProjectForHub(projectId, hubRoot);
  if (!resolved) {
    return { ok: false, reason: 'not-found', error: 'Project not found' };
  }
  const merged = resolved.merged;
  const local = merged?.local;
  if (!merged || !local) {
    return { ok: false, reason: 'not-configured', error: 'Project not set up locally' };
  }

  const workspaceResult = ensureProjectWorkspaceFile(
    resolved.entry.id,
    local,
    merged.workspaceFile,
  );
  if (workspaceResult.status === 'no-repo-dirs') {
    return { ok: false, reason: 'no-repo-dirs', error: 'No repo directories found on disk' };
  }

  if (workspaceResult.status === 'created') {
    writeLocalConfig(hubRoot, {
      ...resolved.localConfig,
      projects: {
        ...resolved.localConfig.projects,
        [resolved.entry.id]: {
          ...local,
          workspaceFile: workspaceResult.workspaceFile,
        },
      },
    });
  }

  const launched = openCursorWorkspace(
    workspaceResult.workspaceFile,
    merged.cursorBin,
    merged.cursorOpenFlags,
  );
  if (!launched) {
    return { ok: false, reason: 'launch-failed', error: 'Failed to open Cursor' };
  }

  return {
    ok: true,
    workspaceFile: workspaceResult.workspaceFile,
    createdWorkspace: workspaceResult.status === 'created',
  };
};