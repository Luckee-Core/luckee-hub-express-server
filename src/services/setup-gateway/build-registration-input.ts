import type { SetupStageContext } from '../../utils/setup-stages';

export type RegistrationInput = {
  name: string;
  description: string;
  dispatcherCwd: string;
  dispatcherWebCwd?: string;
  repoHint: string;
};

/**
 * Facts the gateway needs to register this project (gateway ADR 018): the gateway derives every name,
 * prefix, secret name and port rule itself. Null when the dispatcher repo is not cloned.
 */
export const buildRegistrationInput = (ctx: SetupStageContext): RegistrationInput | null => {
  const dispatcher = ctx.entry.repos.find((repo) => repo.role === 'dispatcher');
  const dispatcherCwd = ctx.dirFor('dispatcher');
  if (!dispatcher || !dispatcherCwd) return null;
  return {
    name: ctx.entry.name,
    description: ctx.entry.description ?? '',
    dispatcherCwd,
    dispatcherWebCwd: ctx.dirFor('dispatcher-web'),
    repoHint: dispatcher.repoName,
  };
};
