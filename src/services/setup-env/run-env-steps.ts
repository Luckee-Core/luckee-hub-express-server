import fs from 'fs';
import path from 'path';

import { readEnvFile } from '../../utils/express-env/read-env-file';
import type { SetupStageContext, SetupStageReporter } from '../../utils/setup-stages';
import { upsertEnvKeys } from '../../utils/supabase-config/upsert-env-keys';
import type { SetupJobStep } from '../terminals/write-job-file';
import { buildEnvStagePlan } from './build-env-stage-plan';
import { checkSpawnFolders } from './check-spawn-folders';

/** The `env` stage steps (ADR 040): one per managed repo, plus the spawn-folder check. */
export const planEnvSteps = (ctx: SetupStageContext): SetupJobStep[] => [
  ...buildEnvStagePlan(ctx).map((plan) => ({
    id: `env-${plan.role}`,
    label: `Wire ${plan.repoName} .env`,
    status: 'pending' as const,
    stageId: 'env',
  })),
  { id: 'env-spawn-folders', label: 'Check dispatcher spawn folders', status: 'pending', stageId: 'env' },
];

/**
 * Runs the `env` stage (ADR 040): copy `.env.example` to `.env` when there is none, then set the hub
 * wiring keys. Other keys are left as they are. Throws when a dispatcher spawn folder is missing.
 */
export const runEnvSteps = async (ctx: SetupStageContext, reporter: SetupStageReporter): Promise<void> => {
  for (const plan of buildEnvStagePlan(ctx)) {
    const stepId = `env-${plan.role}`;
    if (!plan.dir || !fs.existsSync(plan.dir)) {
      throw new Error(`${plan.repoName} is not cloned yet: run the Repos stage first`);
    }
    reporter.step(stepId, { status: 'running' }, `Wiring ${plan.repoName}...`);
    const envPath = path.join(plan.dir, '.env');
    const examplePath = path.join(plan.dir, '.env.example');
    const created = !fs.existsSync(envPath) && fs.existsSync(examplePath);
    if (created) fs.copyFileSync(examplePath, envPath);
    const current = readEnvFile(plan.dir);
    const changes = Object.fromEntries(Object.entries(plan.wiring).filter(([key, value]) => current[key] !== value));
    if (Object.keys(changes).length > 0) upsertEnvKeys(plan.dir, changes);
    const parts = [created ? 'created from .env.example' : '', Object.keys(changes).length ? `set ${Object.keys(changes).join(', ')}` : ''].filter(Boolean);
    reporter.step(stepId, { status: parts.length ? 'done' : 'skipped', message: parts.join('; ') || 'Already wired' });
  }
  reporter.step('env-spawn-folders', { status: 'running' }, 'Checking dispatcher spawn folders...');
  const spawn = checkSpawnFolders(ctx.dirFor('dispatcher'), ctx.projectRoot);
  if (spawn?.status === 'fail') throw new Error(spawn.detail ?? 'Dispatcher spawn folders are wrong');
  reporter.step('env-spawn-folders', { status: spawn ? 'done' : 'skipped', message: spawn?.detail ?? 'No dispatcher repo' });
};
