import { describeRegistrationError, fetchMainGateway, fetchProjectRegistration } from '../../utils/main-gateway';
import type { GatewayProjectRegistration } from '../../utils/main-gateway';
import type { SetupStageContext, SetupStageReporter } from '../../utils/setup-stages';
import type { SetupJobStep } from '../terminals/write-job-file';
import { buildRegistrationInput } from './build-registration-input';

/** The `gateway` stage step (ADR 040). */
export const planGatewaySteps = (): SetupJobStep[] => [
  { id: 'gateway-register', label: 'Register on the main gateway', status: 'pending', stageId: 'gateway' },
];

/**
 * Runs the `gateway` stage (ADR 040): registers the project with one idempotent call
 * (`PUT /api/dispatcher/project-registrations/:id`, gateway ADR 018). Skips when already registered in
 * the current shape, and never overwrites a project registered in an older shape (drift).
 */
export const runGatewaySteps = async (ctx: SetupStageContext, reporter: SetupStageReporter): Promise<void> => {
  const stepId = 'gateway-register';
  if (!ctx.entry.repos.some((repo) => repo.role === 'dispatcher')) {
    reporter.step(stepId, { status: 'skipped', message: 'No dispatcher repo' });
    return;
  }
  const input = buildRegistrationInput(ctx);
  if (!input) throw new Error('Dispatcher repo is not cloned yet: run the Repos stage first');

  reporter.step(stepId, { status: 'running' }, 'Checking main gateway registration...');
  const current = await fetchProjectRegistration(ctx.projectId);
  if (!current.ok || !current.data) throw new Error(describeRegistrationError(current));
  const existing = current.data;
  const hasRows = Boolean(existing.registryService || existing.gatewayProject);
  if (hasRows && existing.drift.length > 0) {
    reporter.step(stepId, {
      status: 'skipped',
      message: `Registered in an older shape (${existing.drift.join(', ')}); left unchanged`,
    });
    return;
  }
  if (existing.registered) {
    reporter.step(stepId, { status: 'skipped', message: 'Already registered' });
    return;
  }

  reporter.log(`🚀 [setupGateway] PUT project registration for ${ctx.projectId}`);
  const result = await fetchMainGateway<GatewayProjectRegistration>(
    `/api/dispatcher/project-registrations/${encodeURIComponent(ctx.projectId)}`,
    { auth: 'admin', method: 'PUT', body: input, timeoutMs: 60_000 },
  );
  if (!result.ok || !result.data?.registered) {
    throw new Error(result.ok ? 'Registration did not complete' : describeRegistrationError(result));
  }
  reporter.step(stepId, { status: 'done', message: `Registered at /${ctx.projectId}/api/...` }, 'Registered on the main gateway');
};
