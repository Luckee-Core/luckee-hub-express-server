import fs from 'fs';
import path from 'path';

import type { ProjectLocalEntry } from '../../services/projects/types';

export type EnsureProjectWorkspaceFileResult =
  | { status: 'existing' | 'created'; workspaceFile: string }
  | { status: 'no-repo-dirs' };

const collectRepoDirs = (local: ProjectLocalEntry): string[] => {
  const dirs = [
    local.expressDir,
    local.webDir,
    local.storageExpressDir,
    local.dispatcherDir,
    ...Object.values(local.repoDirs ?? {}),
  ].filter((dir): dir is string => Boolean(dir?.trim()) && fs.existsSync(dir as string));
  return [...new Set(dirs.map((dir) => path.resolve(dir)))];
};

const commonParent = (dirs: string[]): string => {
  const split = dirs.map((dir) => path.dirname(dir).split(path.sep));
  const shared: string[] = [];
  for (let i = 0; i < split[0].length; i += 1) {
    const segment = split[0][i];
    if (split.every((parts) => parts[i] === segment)) {
      shared.push(segment);
    } else {
      break;
    }
  }
  return shared.join(path.sep) || path.sep;
};

/**
 * Return the project's Cursor workspace file, creating
 * `{commonParent}/{projectId}.code-workspace` from the local repo dirs when none exists.
 */
export const ensureProjectWorkspaceFile = (
  projectId: string,
  local: ProjectLocalEntry,
  existingWorkspaceFile?: string,
): EnsureProjectWorkspaceFileResult => {
  if (existingWorkspaceFile && fs.existsSync(existingWorkspaceFile)) {
    console.log('🔍 [projects.ensureProjectWorkspaceFile] Using existing workspace', {
      projectId,
      workspaceFile: existingWorkspaceFile,
    });
    return { status: 'existing', workspaceFile: existingWorkspaceFile };
  }

  const repoDirs = collectRepoDirs(local);
  console.log('🔍 [projects.ensureProjectWorkspaceFile] No workspace found, collected repo dirs', {
    projectId,
    repoDirs,
  });
  if (repoDirs.length === 0) {
    console.warn('⚠️ [projects.ensureProjectWorkspaceFile] No repo dirs on disk; cannot create workspace', {
      projectId,
    });
    return { status: 'no-repo-dirs' };
  }

  const parent = commonParent(repoDirs);
  const workspaceFile = path.join(parent, `${projectId}.code-workspace`);
  if (fs.existsSync(workspaceFile)) {
    console.log('🔍 [projects.ensureProjectWorkspaceFile] Found workspace at default path', {
      projectId,
      workspaceFile,
    });
    return { status: 'existing', workspaceFile };
  }

  const payload = {
    folders: repoDirs.map((dir) => ({ path: path.relative(parent, dir) || '.' })),
  };
  fs.writeFileSync(workspaceFile, `${JSON.stringify(payload, null, 2)}\n`);
  console.log('✅ [projects.ensureProjectWorkspaceFile] Created workspace', {
    projectId,
    workspaceFile,
    folders: payload.folders,
  });
  return { status: 'created', workspaceFile };
};
