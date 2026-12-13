import fs from 'fs';
import path from 'path';

import { readEnvFile } from '../../utils/express-env/read-env-file';
import { blockedStageProbe, summarizeStageChecks } from '../../utils/setup-stages';
import type { SetupStageCheck, SetupStageContext, SetupStageProbe } from '../../utils/setup-stages';
import { buildEnvStagePlan, readExampleKeys } from './build-env-stage-plan';
import { checkSpawnFolders } from './check-spawn-folders';

/**
 * Probes the `env` stage (ADR 040): each managed repo has a `.env`, hub wiring keys match, dispatcher
 * spawn folders exist. Empty keys the hub cannot fill (e.g. an AI key) are warnings. Read-only.
 */
export const probeEnv = async (ctx: SetupStageContext): Promise<SetupStageProbe> => {
  const plans = buildEnvStagePlan(ctx);
  if (plans.length === 0) {
    return { stageId: 'env', status: 'ready', summary: 'No express repos to configure', checks: [] };
  }
  if (plans.some((plan) => !plan.dir || !fs.existsSync(plan.dir))) {
    return blockedStageProbe('env', 'repos', 'Clone the repos first');
  }
  const checks: SetupStageCheck[] = [];
  for (const plan of plans) {
    const dir = plan.dir as string;
    const hasEnv = fs.existsSync(path.join(dir, '.env'));
    const current = readEnvFile(dir);
    const wrong = Object.entries(plan.wiring).filter(([key, value]) => current[key] !== value).map(([key]) => key);
    checks.push({
      id: `wiring-${plan.role}`,
      label: `${plan.repoName} .env`,
      status: hasEnv && wrong.length === 0 ? 'pass' : 'pending',
      detail: !hasEnv ? 'No .env yet' : wrong.length ? `Will set ${wrong.join(', ')}` : 'Wiring keys set',
    });
    const empty = readExampleKeys(dir)
      .filter((entry) => !entry.optional && !current[entry.key])
      .map((entry) => entry.key)
      .filter((key) => !plan.managedElsewhere.includes(key) && !(key in plan.wiring));
    if (hasEnv && empty.length > 0) {
      checks.push({
        id: `empty-${plan.role}`,
        label: `${plan.repoName} values to fill`,
        status: 'warn',
        detail: `Empty: ${empty.join(', ')}. Set them in the repo's Environment tab if the app needs them.`,
      });
    }
  }
  const spawn = checkSpawnFolders(ctx.dirFor('dispatcher'), ctx.projectRoot);
  if (spawn) checks.push(spawn);
  return summarizeStageChecks('env', checks, {
    ready: 'Every repo .env is wired',
    pending: 'Some .env files need wiring',
  });
};
