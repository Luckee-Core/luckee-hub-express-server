import fs from 'fs';
import path from 'path';

import { processEnsureLocalDatabaseForRun } from '../local-database/process-ensure-local-database-for-run';
import { processRunStorageExpress } from '../launcher/process-run-storage-express';
import { processEnsureSupabaseConfigForRun } from '../supabase-config/process-ensure-supabase-config-for-run';
import { applyWebOpenPath, openInChrome } from '../../utils/launcher';
import {
  apiDepsInstalled,
  detectApiRuntime,
  getStorageExpressRegistryRepo,
  projectHasNextjsRepo,
  processAllocatePorts,
  resolveProjectForHub,
  withResolvedApiPort,
  writeResolvedProjectPorts,
} from '../../utils/projects';
import { upsertEnvKeys } from '../../utils/supabase-config/upsert-env-keys';
import { writeHubPortToEnv } from '../../utils/projects/write-hub-port-to-env';
import type { HubProjectRepoRole, MergedProjectConfig } from '../projects/types';
import { waitForExpressHealth } from '../../utils/projects/wait-for-project-ready';
import {
  findOwnedNextWebUrlFresh,
  isApiRunningAsync,
  waitForOwnedNextWebUrlAsync,
} from '../../utils/projects/port-probes-async';
import {
  buildExpressPtyCommand,
  buildWebOnlyPtyCommand,
  spawnProjectPty,
} from './spawn-project-pty';
import {
  resolveRunTargets,
  runTargetsInclude,
  type ProjectRunTarget,
} from '../launcher/run-project-targets';
import { clearSuppressedRolesForTargets } from './session-registry';
import { stopProjectDevServersForRun } from './stop-project-dev-servers-for-run';
import type { RunEmbeddedResult, TerminalSessionInfo } from './types';
import { writeJobFile } from './write-job-file';

const HUB_TMP = '/tmp/luckee-hub';

const hasNodeModules = (dir?: string): boolean => !!(dir && fs.existsSync(`${dir}/node_modules`));

/**
 * Background: wait for Express, spawn Web PTY, open Chrome, finalize job file.
 */
const completeEmbeddedJob = async (
  jobId: string,
  projectId: string,
  merged: MergedProjectConfig,
  sessions: TerminalSessionInfo[],
  needsExpressWait: boolean,
  webPortStart: number,
  apiUrl: string,
  targets: ProjectRunTarget[],
  openChrome: boolean,
): Promise<void> => {
  const wantsWeb = runTargetsInclude(targets, 'web');
  const wantsExpress = runTargetsInclude(targets, 'express');
  const wantsStorage = runTargetsInclude(targets, 'storage');

  try {
    if (needsExpressWait && wantsExpress) {
      writeJobFile({
        jobId,
        projectId,
        status: 'running',
        message: 'Waiting for Express health...',
        sessions,
        updatedAt: new Date().toISOString(),
      });

      const health = await waitForExpressHealth(
        merged.apiPort,
        merged.healthPath,
        180,
        merged.expressDir,
      );
      if (health.state === 'wrong_port') {
        writeJobFile({
          jobId,
          projectId,
          status: 'failed',
          message:
            `API started on :${health.port}, but Luckee Hub assigned :${merged.apiPort}. ` +
            'Its code picks its own port; make it use the PORT Hub sets.',
          sessions,
          updatedAt: new Date().toISOString(),
        });
        return;
      }
      if (health.state === 'timeout') {
        writeJobFile({
          jobId,
          projectId,
          status: 'failed',
          message: 'Express health check timed out — check the Express terminal tab',
          sessions,
          updatedAt: new Date().toISOString(),
        });
        return;
      }
    }

    let webUrl: string | undefined;
    if (wantsWeb && merged.webDir && projectHasNextjsRepo(merged.registry)) {
      writeJobFile({
        jobId,
        projectId,
        status: 'running',
        message: 'Starting Web dev server (first free port from 3000)...',
        sessions,
        updatedAt: new Date().toISOString(),
      });

      try {
        const webSession = spawnProjectPty({
          projectId,
          role: 'web',
          label: `${projectId} / Web`,
          command: buildWebOnlyPtyCommand(merged),
          cwd: merged.webDir,
          port: webPortStart,
        });
        sessions.push(webSession);
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Failed to spawn Web terminal';
        writeJobFile({
          jobId,
          projectId,
          status: 'failed',
          message,
          sessions,
          updatedAt: new Date().toISOString(),
        });
        return;
      }

      writeJobFile({
        jobId,
        projectId,
        status: 'running',
        message: 'Waiting for Next.js...',
        sessions,
        updatedAt: new Date().toISOString(),
      });

      webUrl = await waitForOwnedNextWebUrlAsync(120, merged.webDir);
      if (!webUrl) {
        webUrl = await findOwnedNextWebUrlFresh(merged.webDir);
      }
      if (webUrl) {
        const { writeFileSync, mkdirSync } = await import('fs');
        mkdirSync(HUB_TMP, { recursive: true });
        writeFileSync(`${HUB_TMP}/${projectId}-web-url.txt`, `${webUrl}\n`);

        const webPort = Number(new URL(webUrl).port) || webPortStart;
        writeResolvedProjectPorts(projectId, {
          apiPort: merged.apiPort,
          webPort,
          webPortStart,
          apiUrl,
          webUrl,
        });
      }
    } else if (wantsExpress && merged.apiPort > 0) {
      writeResolvedProjectPorts(projectId, {
        apiPort: merged.apiPort,
        webPortStart,
        apiUrl,
      });
    }

    if (webUrl && openChrome) {
      openInChrome(applyWebOpenPath(webUrl, merged.registry.webOpenPath));
    }

    const message = webUrl
      ? 'Done'
      : wantsStorage && !wantsExpress && !wantsWeb
        ? 'Storage running'
        : wantsWeb && !wantsExpress
        ? 'Web running (API not started)'
        : wantsExpress && !wantsWeb
          ? 'Express running'
          : 'Express running (Web URL not detected)';

    writeJobFile({
      jobId,
      projectId,
      status: 'completed',
      message,
      webUrl,
      sessions,
      updatedAt: new Date().toISOString(),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Embedded run failed';
    writeJobFile({
      jobId,
      projectId,
      status: 'failed',
      message,
      sessions,
      updatedAt: new Date().toISOString(),
    });
  }
};

type ProcessRunEmbeddedOptions = {
  targets?: ProjectRunTarget[];
  /** Open Chrome at the web URL when Web is ready (default true). Launch links pass false — ADR 035. */
  openChrome?: boolean;
};

/**
 * Spawn embedded PTYs for a project Run job; Express first, Web after health (async).
 * Port checks and stopping old servers are non-blocking (ADR 037), so the hub keeps answering.
 */
export const processRunEmbedded = async (
  projectId: string,
  options: ProcessRunEmbeddedOptions = {},
): Promise<RunEmbeddedResult | null> => {
  const hubRoot = path.resolve(__dirname, '../../..');
  const resolved = await resolveProjectForHub(projectId, hubRoot);
  if (!resolved?.merged) {
    return null;
  }
  const entry = resolved.entry;
  const canonicalProjectId = entry.id;

  const resolvedTargets = resolveRunTargets(entry, options.targets);
  if ('error' in resolvedTargets) {
    return null;
  }
  const targets = resolvedTargets;
  const wantsExpress = runTargetsInclude(targets, 'express');
  const wantsWeb = runTargetsInclude(targets, 'web');
  const wantsStorage = runTargetsInclude(targets, 'storage');

  const merged = resolved.merged;

  const rolesToAllocate: HubProjectRepoRole[] = [];
  if (wantsStorage) {
    rolesToAllocate.push('storage');
  }
  if (wantsExpress) {
    rolesToAllocate.push('express');
  }
  if (wantsWeb) {
    rolesToAllocate.push('web');
  }

  const { apiPort, webPortStart, apiUrl, storagePort } = await processAllocatePorts({
    merged,
    roles: rolesToAllocate,
    hubRoot,
  });

  if (wantsExpress && wantsStorage && storagePort > 0 && merged.expressDir) {
    upsertEnvKeys(merged.expressDir, {
      STORAGE_URL: `http://127.0.0.1:${storagePort}`,
    });
  }
  const runMerged = {
    ...withResolvedApiPort(merged, apiPort),
    webPortStart,
  };
  clearSuppressedRolesForTargets(canonicalProjectId, targets);
  await stopProjectDevServersForRun(canonicalProjectId, entry, runMerged, targets);
  writeResolvedProjectPorts(canonicalProjectId, {
    apiPort,
    webPortStart,
    apiUrl,
  });

  const jobId = `${projectId}-${Date.now()}`;
  const sessions: TerminalSessionInfo[] = [];

  const apiRuntime = detectApiRuntime(runMerged.expressDir);
  if (wantsExpress && runMerged.expressDir && !apiDepsInstalled(runMerged.expressDir)) {
    writeJobFile({
      jobId,
      projectId,
      status: 'failed',
      message:
        apiRuntime === 'python'
          ? 'Python dependencies are not installed — run Setup first'
          : 'Express dependencies are not installed — run Setup first',
      sessions,
      updatedAt: new Date().toISOString(),
    });
    return { jobId, sessions };
  }

  if (
    wantsWeb &&
    runMerged.webDir &&
    projectHasNextjsRepo(runMerged.registry) &&
    !hasNodeModules(runMerged.webDir)
  ) {
    writeJobFile({
      jobId,
      projectId,
      status: 'failed',
      message: 'Web dependencies are not installed — run Setup first',
      sessions,
      updatedAt: new Date().toISOString(),
    });
    return { jobId, sessions };
  }

  if (wantsExpress || wantsStorage) {
    const ensureResult = await processEnsureLocalDatabaseForRun(projectId);
    if ('error' in ensureResult) {
    writeJobFile({
      jobId,
      projectId,
      status: 'failed',
      message: `Postgres setup failed: ${ensureResult.error}`,
      sessions,
      updatedAt: new Date().toISOString(),
    });
      return { jobId, sessions };
    }
  }

  if (wantsExpress) {
    const supabaseEnsure = await processEnsureSupabaseConfigForRun(projectId);
    if ('error' in supabaseEnsure) {
    writeJobFile({
      jobId,
      projectId,
      status: 'failed',
      message: `Supabase setup failed: ${supabaseEnsure.error}`,
      sessions,
      updatedAt: new Date().toISOString(),
    });
      return { jobId, sessions };
    }
  }

  // Storage first, so the API finds it when it starts. Skipped when this repo already
  // listens on the storage port (started by hand or by an earlier Run).
  if (wantsStorage) {
    const storagePort = getStorageExpressRegistryRepo(entry)?.defaultApiPort ?? 0;
    const storageUp = await isApiRunningAsync(storagePort, runMerged.storageExpressDir);
    if (!storageUp) {
      const storage = await processRunStorageExpress(canonicalProjectId);
      if ('error' in storage) {
        writeJobFile({
          jobId,
          projectId,
          status: 'failed',
          message: `Storage: ${storage.error}`,
          sessions,
          updatedAt: new Date().toISOString(),
        });
        return { jobId, sessions };
      }
      sessions.push(...storage.sessions);
    }
  }

  const expressHealthy =
    !runMerged.expressDir || (await isApiRunningAsync(runMerged.apiPort, runMerged.expressDir));

  let needsExpressWait = false;
  if (wantsExpress) {
    needsExpressWait = !!(runMerged.expressDir && !expressHealthy);
  }

  if (needsExpressWait) {
    // Hub owns ports (ADR 039): the repo's .env must agree with the port Hub exports.
    writeHubPortToEnv(runMerged.expressDir!, runMerged.apiPort);
    try {
      const session = spawnProjectPty({
        projectId,
        role: 'express',
        label: `${projectId} / ${apiRuntime === 'python' ? 'Python' : 'Express'}`,
        command: buildExpressPtyCommand(runMerged),
        cwd: runMerged.expressDir!,
        port: runMerged.apiPort,
      });
      sessions.push(session);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to spawn Express terminal';
      writeJobFile({
        jobId,
        projectId,
        status: 'failed',
        message,
        sessions,
        updatedAt: new Date().toISOString(),
      });
      return { jobId, sessions };
    }
  }

  writeJobFile({
    jobId,
    projectId,
    status: 'running',
    message: needsExpressWait
      ? apiRuntime === 'python'
        ? 'Starting Python...'
        : 'Starting Express...'
      : wantsWeb
        ? 'Starting Web...'
        : wantsStorage
          ? 'Starting Storage...'
          : 'Starting...',
    sessions,
    updatedAt: new Date().toISOString(),
  });

  void completeEmbeddedJob(
    jobId,
    projectId,
    runMerged,
    sessions,
    needsExpressWait,
    webPortStart,
    apiUrl,
    targets,
    options.openChrome ?? true,
  ).catch(
    (error: unknown) => {
      const message = error instanceof Error ? error.message : 'Embedded run failed';
      writeJobFile({
        jobId,
        projectId,
        status: 'failed',
        message,
        sessions,
        updatedAt: new Date().toISOString(),
      });
    },
  );

  return { jobId, sessions };
};
