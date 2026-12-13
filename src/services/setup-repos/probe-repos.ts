import fs from 'fs';
import path from 'path';

import { buildProjectRepos, DEFAULT_GITHUB_ORG, resolveLuckeeParent } from '../../utils/projects';
import { summarizeStageChecks } from '../../utils/setup-stages';
import type { SetupStageCheck, SetupStageContext, SetupStageProbe } from '../../utils/setup-stages';

/**
 * Probes the `repos` stage (ADR 040): luckeeParent set, every registry repo cloned and installed,
 * and the Cursor workspace recorded. Read-only.
 */
export const probeRepos = async (ctx: SetupStageContext): Promise<SetupStageProbe> => {
  const checks: SetupStageCheck[] = [];
  const luckeeParent = resolveLuckeeParent(ctx.localConfig);
  checks.push(
    luckeeParent && path.isAbsolute(luckeeParent)
      ? { id: 'luckee-parent', label: 'Projects folder', status: 'pass', detail: path.join(luckeeParent, 'luckee') }
      : { id: 'luckee-parent', label: 'Projects folder', status: 'fail', detail: 'Set the projects folder (luckeeParent) in hub settings' },
  );
  const repos = buildProjectRepos(ctx.entry, ctx.local, ctx.localConfig.githubOrg ?? DEFAULT_GITHUB_ORG);
  for (const repo of repos) {
    const cloned = Boolean(repo.dirExists && repo.localDir && fs.existsSync(path.join(repo.localDir, '.git')));
    checks.push({
      id: `repo-${repo.repoName}`,
      label: repo.repoName,
      status: !cloned ? 'pending' : repo.depsInstalled ? 'pass' : 'pending',
      detail: !cloned ? 'Not cloned' : repo.depsInstalled ? repo.localDir : 'Dependencies not installed',
    });
  }
  const workspaceFile = ctx.local?.workspaceFile;
  checks.push({
    id: 'workspace',
    label: 'Cursor workspace',
    status: workspaceFile && fs.existsSync(workspaceFile) ? 'pass' : 'pending',
    detail: workspaceFile ?? 'Not written yet',
  });
  return summarizeStageChecks('repos', checks, {
    ready: `${repos.length} repos cloned and installed`,
    pending: 'Some repos are not cloned or installed yet',
  });
};
