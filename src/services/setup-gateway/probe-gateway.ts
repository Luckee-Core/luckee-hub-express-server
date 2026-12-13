import fs from 'fs';

import { describeRegistrationError, fetchProjectRegistration } from '../../utils/main-gateway';
import { blockedStageProbe, summarizeStageChecks } from '../../utils/setup-stages';
import type { SetupStageCheck, SetupStageContext, SetupStageProbe } from '../../utils/setup-stages';
import { buildRegistrationInput } from './build-registration-input';

/**
 * Probes the `gateway` stage (ADR 040): is the project registered on the main gateway with its three
 * session tables, and in the current shape (no drift)? Read-only.
 */
export const probeGateway = async (ctx: SetupStageContext): Promise<SetupStageProbe> => {
  if (!ctx.entry.repos.some((repo) => repo.role === 'dispatcher')) {
    return {
      stageId: 'gateway',
      status: 'ready',
      summary: 'No dispatcher repo: not served through the main gateway',
      checks: [{ id: 'dispatcher', label: 'Dispatcher repo', status: 'skipped' }],
    };
  }
  const input = buildRegistrationInput(ctx);
  if (!input || !fs.existsSync(input.dispatcherCwd)) {
    return blockedStageProbe('gateway', 'repos', 'Clone the dispatcher repo first');
  }
  const response = await fetchProjectRegistration(ctx.projectId);
  if (!response.ok || !response.data) {
    return {
      stageId: 'gateway',
      status: 'failed',
      summary: describeRegistrationError(response),
      checks: [{ id: 'registration', label: 'Main gateway', status: 'fail', detail: describeRegistrationError(response) }],
    };
  }
  const status = response.data;
  const tables = Object.entries(status.sessionTables).filter(([, exists]) => !exists).map(([tier]) => tier);
  const checks: SetupStageCheck[] = [
    {
      id: 'project',
      label: 'Registered project',
      status: status.registryService && status.gatewayProject ? 'pass' : 'pending',
      detail: status.gatewayProject ? `/${ctx.projectId}/api/... on the main gateway` : 'Not registered yet',
    },
    {
      id: 'session-tables',
      label: 'Session tables',
      status: tables.length === 0 ? 'pass' : 'pending',
      detail: tables.length === 0 ? 'dispatcher, storage and api' : `Missing: ${tables.join(', ')}`,
    },
  ];
  if (status.drift.length > 0) {
    checks.push({
      id: 'drift',
      label: 'Registration shape',
      status: 'warn',
      detail: `Registered in an older shape (${status.drift.join(', ')}); Setup leaves it unchanged`,
    });
  }
  return summarizeStageChecks('gateway', checks, {
    ready: 'Registered on the main gateway',
    pending: 'Not registered on the main gateway yet',
  });
};
