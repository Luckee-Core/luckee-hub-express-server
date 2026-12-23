import fs from 'fs';
import path from 'path';

import type {
  HubLocalConfig,
  ProjectLocalEntry,
  ProjectRegistryEntry,
  ProjectRegistryRepoEntry,
} from '../../services/projects/types';
import type { SetupJobStep } from '../terminals/write-job-file';
import {
  buildSetupSteps,
  getSetupCloneStepId,
  getSetupInstallStepId,
  getSetupWorkspaceStepId,
} from '../../utils/launcher/setup-job';
import type { SetupStageContext, SetupStageReporter } from '../../utils/setup-stages';
import {
  cloneGitRepo,
  DEFAULT_GITHUB_ORG,
  getNextjsRegistryRepo,
  installRepoDeps,
  resolveLuckeeParent,
  resolveProjectClonePaths,
  resolveProjectWorkspaceFilePath,
  toGithubRepoUrl,
  writeLocalConfig,
  writeProjectWorkspaceFile,
} from '../../utils/projects';
import { getHubRoot } from '../../utils/projects/get-hub-root';
import { toHubProjectId } from '../code-control-catalog/to-hub-project-id';

export type SetupProjectPaths = {
  webDir?: string;
  expressDir?: string;
  storageExpressDir?: string;
  workspaceFile?: string;
  repoDirs?: Record<string, string>;
  dispatcherDir?: string;
};

const upsertProjectLocalEntry = (
  localConfig: HubLocalConfig,
  projectId: string,
  paths: SetupProjectPaths,
  webPortStart?: number,
): HubLocalConfig => {
  const existing = localConfig.projects?.[projectId] ?? {};
  const nextEntry: ProjectLocalEntry = {
    ...existing,
    enabled: true,
    ...(paths.webDir ? { webDir: paths.webDir } : {}),
    ...(paths.expressDir ? { expressDir: paths.expressDir } : {}),
    ...(paths.storageExpressDir ? { storageExpressDir: paths.storageExpressDir } : {}),
    ...(paths.workspaceFile ? { workspaceFile: paths.workspaceFile } : {}),
    ...(paths.repoDirs && Object.keys(paths.repoDirs).length > 0
      ? { repoDirs: { ...existing.repoDirs, ...paths.repoDirs } }
      : {}),
    ...(paths.dispatcherDir ? { dispatcherDir: paths.dispatcherDir } : {}),
    ...(webPortStart !== undefined ? { webPortStart } : {}),
  };

  return {
    ...localConfig,
    projects: {
      ...localConfig.projects,
      [projectId]: nextEntry,
    },
  };
};

/**
 * Folder for one registry repo. The first repo of each type keeps the typed path
 * (webDir / expressDir / storageExpressDir); any other repo of that type, such as a
 * dispatcher or dispatcher-web, clones beside it as `{projectRoot}/{repoName}`.
 */
const resolveRepoDir = (
  paths: ResolvedSetupPaths,
  registry: ProjectRegistryEntry,
  repo: ProjectRegistryRepoEntry,
): string => {
  const primary = registry.repos.find((candidate) => candidate.repoType === repo.repoType);
  if (primary?.repoName === repo.repoName) {
    const typed =
      repo.repoType === 'express'
        ? paths.expressDir
        : repo.repoType === 'storage-express'
          ? paths.storageExpressDir
          : paths.webDir;
    if (typed) {
      return typed;
    }
  }
  return path.join(paths.projectRoot, repo.repoName);
};

/**
 * hub.local.json `repoDirs` for repos that are not the first of their type.
 */
const buildExtraRepoDirs = (
  paths: ResolvedSetupPaths,
  registry: ProjectRegistryEntry,
): Record<string, string> => {
  const extra: Record<string, string> = {};
  for (const repo of registry.repos) {
    const primary = registry.repos.find((candidate) => candidate.repoType === repo.repoType);
    if (primary?.repoName !== repo.repoName) {
      extra[repo.repoName] = resolveRepoDir(paths, registry, repo);
    }
  }
  return extra;
};

type ResolvedSetupPaths = SetupProjectPaths & {
  luckeeRoot: string;
  projectRoot: string;
};

const existingDirectory = (dir: string | undefined): string | undefined =>
  dir && fs.existsSync(dir) ? dir : undefined;

/**
 * Find a checkout cloned by hand at `{luckeeParent}/{projectId}/` (outside luckee/)
 * that contains at least one registry repo folder.
 */
const findManualProjectRoot = (
  luckeeParent: string,
  registry: ProjectRegistryEntry,
  localConfig: HubLocalConfig,
): string | undefined => {
  const hasRepo = (root: string): boolean => registry.repos.some((repo) => fs.existsSync(path.join(root, repo.repoName)));
  for (const folder of [registry.id, toHubProjectId(registry.name)]) {
    const root = path.join(luckeeParent, folder);
    if (hasRepo(root)) {
      return root;
    }
  }
  // Projects can share a folder (ADR 041): look in and beside the folders other projects already use,
  // then one level down in the parent and in luckee/.
  const recorded = Object.values(localConfig.projects ?? {}).flatMap((entry) =>
    [entry.webDir, entry.expressDir, entry.storageExpressDir, entry.dispatcherDir, ...Object.values(entry.repoDirs ?? {})].filter(
      (dir): dir is string => typeof dir === 'string' && dir.trim().length > 0,
    ),
  );
  const projectFolders = [...new Set(recorded.map((dir) => path.dirname(path.resolve(dir))))];
  const bases = [...new Set([...projectFolders.map((dir) => path.dirname(dir)), luckeeParent, path.join(luckeeParent, 'luckee')])];
  const direct = projectFolders.find(hasRepo);
  if (direct) {
    return direct;
  }
  for (const base of bases) {
    let names: string[] = [];
    try {
      names = fs.readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).map((entry) => entry.name).sort();
    } catch {
      continue;
    }
    const root = names.map((name) => path.join(base, name)).find(hasRepo);
    if (root) {
      return root;
    }
  }
  return undefined;
};

/** True when the workspace file already lists every one of these repo folder names. */
const workspaceListsRepo = (workspaceFile: string, repoNames: string[]): boolean => {
  try {
    const text = fs.readFileSync(workspaceFile, 'utf8');
    return repoNames.length > 0 && repoNames.every((name) => new RegExp(`"path"\\s*:\\s*"(?:[^"]*/)?${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/?"`).test(text));
  } catch {
    return false;
  }
};

/**
 * Find this project's `.code-workspace` directly inside the project folder (ADR 041): `{projectId}.code-workspace`,
 * else one that already lists all of the project's repos. Another project's workspace in a shared folder is never taken.
 */
const findWorkspaceInProjectRoot = (projectRoot: string, projectId: string, repoNames: string[]): string | undefined => {
  const preferred = resolveProjectWorkspaceFilePath(projectRoot, projectId);
  if (fs.existsSync(preferred)) {
    return preferred;
  }
  try {
    return fs
      .readdirSync(projectRoot)
      .filter((name) => name.endsWith('.code-workspace'))
      .map((name) => path.join(projectRoot, name))
      .find((file) => workspaceListsRepo(file, repoNames));
  } catch {
    return undefined;
  }
};

/**
 * Prefer checkouts already recorded in hub.local.json.
 * Fresh projects still clone under `{luckeeParent}/luckee/{projectId}/`.
 */
const resolveSetupPaths = (
  luckeeParent: string,
  registry: ProjectRegistryEntry,
  localConfig: HubLocalConfig,
  projectId: string,
): ResolvedSetupPaths => {
  const cloned = resolveProjectClonePaths(luckeeParent, registry);
  const existing = localConfig.projects?.[projectId];
  const existingWebDir = existingDirectory(existing?.webDir);
  const existingExpressDir = existingDirectory(existing?.expressDir);
  const existingStorageExpressDir = existingDirectory(existing?.storageExpressDir);
  const webSatisfied = !cloned.webDir || !!existingWebDir;
  const expressSatisfied = !cloned.expressDir || !!existingExpressDir;
  const storageSatisfied = !cloned.storageExpressDir || !!existingStorageExpressDir;
  const usingExistingCheckout =
    webSatisfied &&
    expressSatisfied &&
    storageSatisfied &&
    (!!existingWebDir || !!existingExpressDir || !!existingStorageExpressDir);

  if (!usingExistingCheckout) {
    const manualRoot = findManualProjectRoot(luckeeParent, registry, localConfig);
    const projectRoot = manualRoot ?? cloned.projectRoot;
    const inRoot = (dir: string | undefined): string | undefined =>
      dir ? path.join(projectRoot, path.basename(dir)) : undefined;
    const existingWorkspace = findWorkspaceInProjectRoot(projectRoot, projectId, registry.repos.map((repo) => repo.repoName));

    return {
      luckeeRoot: path.dirname(projectRoot),
      projectRoot,
      webDir: inRoot(cloned.webDir),
      expressDir: inRoot(cloned.expressDir),
      storageExpressDir: inRoot(cloned.storageExpressDir),
      workspaceFile: existingWorkspace ?? resolveProjectWorkspaceFilePath(projectRoot, projectId),
    };
  }

  const webDir = existingWebDir ?? cloned.webDir;
  const expressDir = existingExpressDir ?? cloned.expressDir;
  const storageExpressDir = existingStorageExpressDir ?? cloned.storageExpressDir;
  const projectRoot = path.dirname(
    webDir ?? expressDir ?? storageExpressDir ?? cloned.projectRoot,
  );
  const existingWorkspace =
    existingDirectory(existing?.workspaceFile) ?? findWorkspaceInProjectRoot(projectRoot, projectId, registry.repos.map((repo) => repo.repoName));

  return {
    luckeeRoot: path.dirname(projectRoot),
    projectRoot,
    webDir,
    expressDir,
    storageExpressDir,
    workspaceFile: existingWorkspace ?? resolveProjectWorkspaceFilePath(projectRoot, projectId),
  };
};

/**
 * Folder of the project's dispatcher repo, when the registry lists one.
 */
const dispatcherDirFor = (
  paths: ResolvedSetupPaths,
  registry: ProjectRegistryEntry,
): string | undefined => {
  const dispatcher = registry.repos.find((repo) => repo.role === 'dispatcher');
  return dispatcher ? resolveRepoDir(paths, registry, dispatcher) : undefined;
};

/**
 * The `repos` stage steps (ADR 040), each tagged with its stage: clone each repo, workspace file, install each repo.
 */
export const planReposSteps = (ctx: SetupStageContext): SetupJobStep[] =>
  buildSetupSteps(ctx.entry).map((step) => ({ ...step, stageId: 'repos' }));

/**
 * Runs the `repos` stage (ADR 012, ADR 040): clone every registry repo into `{luckeeParent}/luckee/{projectId}/`,
 * write the Cursor workspace and hub.local.json paths, then npm install. Idempotent: existing clones and
 * node_modules are skipped. Throws with a readable message on failure, after saving the paths it has.
 */
export const runReposSteps = async (ctx: SetupStageContext, reporter: SetupStageReporter): Promise<void> => {
  const projectId = ctx.projectId;
  const registry = ctx.entry;
  const localConfig = ctx.localConfig;
  const luckeeParent = resolveLuckeeParent(localConfig);
  if (!luckeeParent) {
    throw new Error('Set luckeeParent in hub config before running Setup');
  }
  if (!path.isAbsolute(luckeeParent)) {
    throw new Error('luckeeParent must be an absolute path');
  }
  const githubOrg = localConfig.githubOrg ?? DEFAULT_GITHUB_ORG;
  const paths = resolveSetupPaths(luckeeParent, registry, localConfig, projectId);
  const projectGithubOrg = registry.githubOrg ?? githubOrg;
  const nvmSh = ctx.nvmSh;
  const debugLog = { write: (line: string): void => reporter.log(line) };

  const publishStep = (
    stepId: string,
    patch: { status?: 'pending' | 'running' | 'done' | 'skipped' | 'failed'; message?: string },
    topLevelMessage?: string,
  ): void => {
    reporter.step(stepId, patch, topLevelMessage);
  };

  const publishOutput = (_stepId: string, line: string): void => {
    reporter.log(`📥 [setupRepos.runReposSteps] ${line}`);
  };

  try {
    debugLog.write(`🚀 [setupRepos.runReposSteps] Setup started for ${projectId}`);
    fs.mkdirSync(paths.luckeeRoot, { recursive: true });
    fs.mkdirSync(paths.projectRoot, { recursive: true });

    for (const repo of registry.repos) {
      const stepId = getSetupCloneStepId(repo.repoName);
      const destDir = resolveRepoDir(paths, registry, repo);

      debugLog.write(`🚀 [setupRepos.runReposSteps] Cloning ${repo.repoName} into ${destDir}`);
      publishStep(stepId, { status: 'running' }, `Cloning ${repo.repoName}...`);

      const repoUrl = toGithubRepoUrl(repo.githubOrg ?? projectGithubOrg, repo.repoName);
      if (!repoUrl) {
        throw new Error(`Missing repo URL for ${repo.repoName}`);
      }

      const cloneResult = cloneGitRepo(repoUrl, destDir);
      debugLog.write(
        `✅ [setupRepos.runReposSteps] ${cloneResult === 'cloned' ? 'Cloned' : 'Skipped clone'} ${repo.repoName}`,
      );
      publishStep(
        stepId,
        {
          status: cloneResult === 'cloned' ? 'done' : 'skipped',
          message: cloneResult === 'cloned' ? 'Cloned' : 'Already cloned',
        },
        cloneResult === 'cloned' ? `Cloned ${repo.repoName}` : `Skipped clone ${repo.repoName}`,
      );
    }

    const workspaceFile = paths.workspaceFile ?? resolveProjectWorkspaceFilePath(paths.projectRoot, projectId);
    const workspaceStepId = getSetupWorkspaceStepId();
    debugLog.write(`🚀 [setupRepos.runReposSteps] Checking Cursor workspace ${workspaceFile}`);
    publishStep(workspaceStepId, { status: 'running' }, 'Checking Cursor workspace...');

    const workspaceResult = writeProjectWorkspaceFile(
      workspaceFile,
      registry.repos.map((repo) => resolveRepoDir(paths, registry, repo)),
    );
    const workspaceMessage = {
      written: 'Created',
      updated: `Added ${workspaceResult.added.join(', ')}`,
      unchanged: 'All repos already listed',
      unreadable: 'Could not parse workspace file; left it unchanged',
    }[workspaceResult.status];
    debugLog.write(
      `${workspaceResult.status === 'unreadable' ? '⚠️' : '✅'} [setupRepos.runReposSteps] Cursor workspace ${workspaceFile}: ${workspaceMessage}`,
    );
    publishStep(
      workspaceStepId,
      {
        status:
          workspaceResult.status === 'written' || workspaceResult.status === 'updated'
            ? 'done'
            : 'skipped',
        message: workspaceMessage,
      },
      `Cursor workspace: ${workspaceMessage}`,
    );

    const nextjsRepo = getNextjsRegistryRepo(registry);
    const webPortStart =
      localConfig.projects?.[projectId]?.webPortStart ?? nextjsRepo?.defaultWebPortStart;
    const hubRoot = getHubRoot();
    writeLocalConfig(
      hubRoot,
      upsertProjectLocalEntry(
        localConfig,
        projectId,
        {
          webDir: paths.webDir,
          expressDir: paths.expressDir,
          storageExpressDir: paths.storageExpressDir,
          workspaceFile,
          repoDirs: buildExtraRepoDirs(paths, registry),
          dispatcherDir: dispatcherDirFor(paths, registry),
        },
        webPortStart,
      ),
    );

    for (const repo of registry.repos) {
      const stepId = getSetupInstallStepId(repo.repoName);
      const destDir = resolveRepoDir(paths, registry, repo);

      debugLog.write(`🚀 [setupRepos.runReposSteps] install dependencies in ${destDir}`);
      publishStep(stepId, { status: 'running' }, `Installing dependencies in ${repo.repoName}...`);

      const installResult = await installRepoDeps(destDir, nvmSh, (line) => publishOutput(stepId, line));
      debugLog.write(
        `✅ [setupRepos.runReposSteps] ${installResult === 'installed' ? 'Installed' : 'Skipped install'} ${repo.repoName}`,
      );
      publishStep(
        stepId,
        {
          status: installResult === 'installed' ? 'done' : 'skipped',
          message: installResult === 'installed' ? 'Installed' : 'Already installed',
        },
        installResult === 'installed'
          ? `Installed ${repo.repoName}`
          : `Skipped install ${repo.repoName}`,
      );
    }

    debugLog.write(`✅ [setupRepos.runReposSteps] Repos ready for ${projectId}`);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Setup failed';
    debugLog.write(`❌ [setupRepos.runReposSteps] ${message}`);
    const nextjsRepo = getNextjsRegistryRepo(registry);
    const webPortStart =
      localConfig.projects?.[projectId]?.webPortStart ?? nextjsRepo?.defaultWebPortStart;

    try {
      const hubRoot = getHubRoot();
      writeLocalConfig(
        hubRoot,
        upsertProjectLocalEntry(
          localConfig,
          projectId,
          {
            webDir: paths.webDir,
            expressDir: paths.expressDir,
            storageExpressDir: paths.storageExpressDir,
            repoDirs: buildExtraRepoDirs(paths, registry),
            dispatcherDir: dispatcherDirFor(paths, registry),
            workspaceFile: paths.workspaceFile ?? resolveProjectWorkspaceFilePath(paths.projectRoot, projectId),
          },
          webPortStart,
        ),
      );
    } catch {
      // Best-effort: preserve cloned paths even when install fails.
    }

    throw error instanceof Error ? error : new Error(message);
  }
};
