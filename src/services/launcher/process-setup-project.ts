import fs from 'fs';
import path from 'path';

import type {
  HubLocalConfig,
  ProjectLocalEntry,
  ProjectRegistryEntry,
  ProjectRegistryRepoEntry,
} from '../../services/projects/types';
import { writeJobFile } from '../terminals/write-job-file';
import type { LauncherJobFile } from '../terminals/write-job-file';
import { createSetupDebugLog } from '../../utils/launcher/log-setup-debug';
import {
  buildSetupSteps,
  expireStaleSetupJobs,
  getActiveSetupJobId,
  getSetupCloneStepId,
  getSetupInstallStepId,
  getSetupWorkspaceStepId,
  writeSetupJobStep,
} from '../../utils/launcher/setup-job';
import {
  cloneGitRepo,
  DEFAULT_GITHUB_ORG,
  getNextjsRegistryRepo,
  installRepoDeps,
  readLocalConfig,
  readRegistry,
  resolveLuckeeParent,
  resolveProjectClonePaths,
  resolveProjectWorkspaceFilePath,
  toGithubRepoUrl,
  writeLocalConfig,
  writeProjectWorkspaceFile,
} from '../../utils/projects';
import { getHubRoot } from '../../utils/projects/get-hub-root';
import { processImportCodeControlSystem } from '../code-control-catalog/process-import-code-control-system';

export type SetupProjectResult = {
  jobId: string;
};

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
): string | undefined => {
  const root = path.join(luckeeParent, registry.id);
  const hasRepo = registry.repos.some((repo) => fs.existsSync(path.join(root, repo.repoName)));
  return hasRepo ? root : undefined;
};

/**
 * Find an existing `.code-workspace` directly inside the project folder.
 * Prefers `{projectId}.code-workspace`, otherwise the only workspace present.
 */
const findWorkspaceInProjectRoot = (projectRoot: string, projectId: string): string | undefined => {
  const preferred = resolveProjectWorkspaceFilePath(projectRoot, projectId);
  if (fs.existsSync(preferred)) {
    return preferred;
  }
  try {
    const found = fs
      .readdirSync(projectRoot)
      .filter((name) => name.endsWith('.code-workspace'))
      .map((name) => path.join(projectRoot, name));
    return found.length === 1 ? found[0] : undefined;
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
    const manualRoot = findManualProjectRoot(luckeeParent, registry);
    const projectRoot = manualRoot ?? cloned.projectRoot;
    const inRoot = (dir: string | undefined): string | undefined =>
      dir ? path.join(projectRoot, path.basename(dir)) : undefined;
    const existingWorkspace = findWorkspaceInProjectRoot(projectRoot, projectId);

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
    existingDirectory(existing?.workspaceFile) ?? findWorkspaceInProjectRoot(projectRoot, projectId);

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

const runSetupJob = async (
  jobId: string,
  projectId: string,
  registry: ProjectRegistryEntry,
  localConfig: HubLocalConfig,
  luckeeParent: string,
  githubOrg: string,
): Promise<void> => {
  const paths = resolveSetupPaths(luckeeParent, registry, localConfig, projectId);
  const projectGithubOrg = registry.githubOrg ?? githubOrg;
  const nvmSh = localConfig.nvmSh ?? `${process.env.HOME}/.nvm/nvm.sh`;
  const debugLog = createSetupDebugLog(jobId);
  let lastOutputFlushMs = 0;

  const publishStep = (
    stepId: string,
    patch: { status?: 'pending' | 'running' | 'done' | 'skipped' | 'failed'; message?: string },
    topLevelMessage?: string,
  ): void => {
    writeSetupJobStep(jobId, stepId, patch, topLevelMessage, debugLog.tail());
  };

  const publishOutput = (stepId: string, line: string): void => {
    debugLog.write(`📥 [launcher.processSetupProject] ${line}`);
    const now = Date.now();
    if (now - lastOutputFlushMs < 400) {
      return;
    }
    lastOutputFlushMs = now;
    publishStep(stepId, { status: 'running', message: line }, line);
  };

  try {
    const jobPath = path.join('/tmp/luckee-hub/jobs', `${jobId}.json`);
    if (fs.existsSync(jobPath)) {
      const currentJob = JSON.parse(fs.readFileSync(jobPath, 'utf8')) as LauncherJobFile;
      writeJobFile({
        ...currentJob,
        message: `Debug log: ${debugLog.filePath}`,
        logTail: debugLog.tail(),
        updatedAt: new Date().toISOString(),
      });
    }

    debugLog.write(`🚀 [launcher.processSetupProject] Setup started for ${projectId}`);
    fs.mkdirSync(paths.luckeeRoot, { recursive: true });
    fs.mkdirSync(paths.projectRoot, { recursive: true });

    for (const repo of registry.repos) {
      const stepId = getSetupCloneStepId(repo.repoName);
      const destDir = resolveRepoDir(paths, registry, repo);

      debugLog.write(`🚀 [launcher.processSetupProject] Cloning ${repo.repoName} into ${destDir}`);
      publishStep(stepId, { status: 'running' }, `Cloning ${repo.repoName}...`);

      const repoUrl = toGithubRepoUrl(repo.githubOrg ?? projectGithubOrg, repo.repoName);
      if (!repoUrl) {
        throw new Error(`Missing repo URL for ${repo.repoName}`);
      }

      const cloneResult = cloneGitRepo(repoUrl, destDir);
      debugLog.write(
        `✅ [launcher.processSetupProject] ${cloneResult === 'cloned' ? 'Cloned' : 'Skipped clone'} ${repo.repoName}`,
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
    debugLog.write(`🚀 [launcher.processSetupProject] Checking Cursor workspace ${workspaceFile}`);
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
      `${workspaceResult.status === 'unreadable' ? '⚠️' : '✅'} [launcher.processSetupProject] Cursor workspace ${workspaceFile}: ${workspaceMessage}`,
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

      debugLog.write(`🚀 [launcher.processSetupProject] install dependencies in ${destDir}`);
      publishStep(stepId, { status: 'running' }, `Installing dependencies in ${repo.repoName}...`);

      const installResult = await installRepoDeps(destDir, nvmSh, (line) => publishOutput(stepId, line));
      debugLog.write(
        `✅ [launcher.processSetupProject] ${installResult === 'installed' ? 'Installed' : 'Skipped install'} ${repo.repoName}`,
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

    const completedJobPath = path.join('/tmp/luckee-hub/jobs', `${jobId}.json`);
    const currentJob = fs.existsSync(completedJobPath)
      ? (JSON.parse(fs.readFileSync(completedJobPath, 'utf8')) as LauncherJobFile)
      : null;

    debugLog.write(`✅ [launcher.processSetupProject] Setup complete for ${projectId}`);
    writeJobFile({
      jobId,
      projectId,
      status: 'completed',
      message: 'Setup complete',
      steps: currentJob?.steps,
      logTail: debugLog.tail(),
      updatedAt: new Date().toISOString(),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Setup failed';
    debugLog.write(`❌ [launcher.processSetupProject] ${message}`);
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

    const jobPath = path.join('/tmp/luckee-hub/jobs', `${jobId}.json`);
    const currentJob = fs.existsSync(jobPath)
      ? (JSON.parse(fs.readFileSync(jobPath, 'utf8')) as LauncherJobFile)
      : null;

    const failedSteps = currentJob?.steps?.map((step) =>
      step.status === 'running' || step.status === 'pending'
        ? { ...step, status: 'failed' as const, message }
        : step,
    );

    writeJobFile({
      jobId,
      projectId,
      status: 'failed',
      message,
      steps: failedSteps,
      logTail: debugLog.tail(),
      updatedAt: new Date().toISOString(),
    });
  }
};

/**
 * Re-import a Code Control linked project so repos added in Code Control after the
 * first import (such as dispatcher repos) are cloned and put in the workspace.
 * Best-effort: setup carries on with the registry as it is when Code Control is unreachable.
 */
const refreshFromCodeControl = async (entry: ProjectRegistryEntry | undefined): Promise<void> => {
  const softwareSystemId = entry?.codeControl?.softwareSystemId;
  if (!softwareSystemId) {
    return;
  }
  try {
    const result = await processImportCodeControlSystem(softwareSystemId);
    if ('error' in result) {
      console.warn('⚠️ [launcher.processSetupProject] Code Control refresh failed', {
        projectId: entry.id,
        error: result.error,
      });
      return;
    }
    console.log('✅ [launcher.processSetupProject] Refreshed repos from Code Control', {
      projectId: entry.id,
      repoNames: result.repoNames,
    });
  } catch (error: unknown) {
    console.warn('⚠️ [launcher.processSetupProject] Code Control refresh failed', {
      projectId: entry.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

/**
 * Start async setup: clone project repos and npm install into luckee/.
 */
export const processSetupProject = async (
  projectId: string,
): Promise<SetupProjectResult | { error: string }> => {
  const hubRoot = getHubRoot();
  await refreshFromCodeControl(readRegistry(hubRoot).find((project) => project.id === projectId));
  const registry = readRegistry(hubRoot);
  const localConfig = readLocalConfig(hubRoot);
  const entry = registry.find((project) => project.id === projectId);

  if (!entry) {
    return { error: 'Project not found in catalog' };
  }

  const luckeeParent = resolveLuckeeParent(localConfig);
  if (!luckeeParent) {
    return { error: 'Set luckeeParent in hub config before running Setup' };
  }

  if (!path.isAbsolute(luckeeParent)) {
    return { error: 'luckeeParent must be an absolute path' };
  }

  expireStaleSetupJobs(projectId);

  const activeJobId = getActiveSetupJobId(projectId);
  if (activeJobId) {
    return { jobId: activeJobId };
  }

  const githubOrg = localConfig.githubOrg ?? DEFAULT_GITHUB_ORG;
  const jobId = `setup-${projectId}-${Date.now()}`;
  const steps = buildSetupSteps(entry);

  writeJobFile({
    jobId,
    projectId,
    status: 'running',
    message: 'Starting setup...',
    steps,
    updatedAt: new Date().toISOString(),
  });

  void runSetupJob(jobId, projectId, entry, localConfig, luckeeParent, githubOrg);

  return { jobId };
};
