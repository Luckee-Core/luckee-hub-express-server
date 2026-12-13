import fs from 'fs';
import path from 'path';

import type { LauncherJobFile, SetupJobStep } from '../../services/terminals/write-job-file';
import { writeJobFile } from '../../services/terminals/write-job-file';
import { createSetupDebugLog } from '../launcher/log-setup-debug';
import { writeSetupJobStep } from '../launcher/setup-job';
import type { SetupStageReporter } from './types';

const HUB_JOBS_DIR = '/tmp/luckee-hub/jobs';
/** Under the 2-minute stale rule in expireStaleSetupJobs, so quiet steps (migrations, cold starts) survive. */
const HEARTBEAT_MS = 30_000;
const OUTPUT_FLUSH_MS = 400;

const readJob = (jobId: string): LauncherJobFile | null => {
  const filePath = path.join(HUB_JOBS_DIR, `${jobId}.json`);
  return fs.existsSync(filePath) ? (JSON.parse(fs.readFileSync(filePath, 'utf8')) as LauncherJobFile) : null;
};

/**
 * Starts a setup launcher job (ADR 040): writes the job file with its planned steps, returns the id,
 * and runs `work` in the background with a reporter and a heartbeat. The id starts with
 * `setup-{projectId}-` so the existing active/stale setup job rules apply to it.
 */
export const startSetupJob = (input: {
  projectId: string;
  kind: string;
  steps: SetupJobStep[];
  startMessage: string;
  doneMessage: string;
  work: (reporter: SetupStageReporter) => Promise<void>;
}): { jobId: string } => {
  const jobId = `setup-${input.projectId}-${input.kind}-${Date.now()}`;
  const debugLog = createSetupDebugLog(jobId);
  writeJobFile({
    jobId,
    projectId: input.projectId,
    status: 'running',
    message: input.startMessage,
    steps: input.steps,
    updatedAt: new Date().toISOString(),
  });

  let lastFlushMs = 0;
  let lastStepId: string | null = null;
  const reporter: SetupStageReporter = {
    step: (stepId, patch, message) => {
      lastStepId = stepId;
      debugLog.write(`🚀 [setupStages.${input.kind}] ${stepId}: ${patch.status ?? ''} ${patch.message ?? message ?? ''}`.trim());
      writeSetupJobStep(jobId, stepId, patch, message, debugLog.tail());
    },
    log: (line) => {
      debugLog.write(line);
      const now = Date.now();
      if (now - lastFlushMs < OUTPUT_FLUSH_MS) return;
      lastFlushMs = now;
      const job = readJob(jobId);
      if (job) writeJobFile({ ...job, logTail: debugLog.tail(), updatedAt: new Date().toISOString() });
    },
  };

  const heartbeat = setInterval(() => {
    const job = readJob(jobId);
    if (job?.status === 'running') writeJobFile({ ...job, updatedAt: new Date().toISOString() });
  }, HEARTBEAT_MS);

  void (async () => {
    try {
      await input.work(reporter);
      const job = readJob(jobId);
      debugLog.write(`✅ [setupStages.${input.kind}] ${input.doneMessage}`);
      writeJobFile({
        ...(job ?? { jobId, projectId: input.projectId }),
        status: 'completed',
        message: input.doneMessage,
        logTail: debugLog.tail(),
        updatedAt: new Date().toISOString(),
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Setup failed';
      debugLog.write(`❌ [setupStages.${input.kind}] ${message}`);
      const job = readJob(jobId);
      const steps = job?.steps?.map((step) =>
        step.status === 'running' || (step.status === 'pending' && step.id === lastStepId)
          ? { ...step, status: 'failed' as const, message }
          : step,
      );
      writeJobFile({
        ...(job ?? { jobId, projectId: input.projectId }),
        status: 'failed',
        message,
        steps,
        logTail: debugLog.tail(),
        updatedAt: new Date().toISOString(),
      });
    } finally {
      clearInterval(heartbeat);
    }
  })();

  return { jobId };
};
