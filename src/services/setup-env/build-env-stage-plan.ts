import fs from 'fs';
import path from 'path';

import { parseEnvExample } from '../../utils/express-env/parse-env-example';
import type { SetupStageContext } from '../../utils/setup-stages';
import type { EnvStageRepoPlan, EnvStageRole } from './types';

const ROLES: EnvStageRole[] = ['storage', 'dispatcher', 'express'];

/** Secrets the gateway and dispatcher issue at spawn (ADR 015): never written, never reported missing. */
const RUNTIME_SECRET_KEYS = ['DISPATCHER_GATE_SECRET', 'DISPATCHER_INFRA_ADMIN_SECRET', 'DISPATCHER_ADMIN_SECRET'];

/** Keys a repo's `.env.example` declares (active or commented). */
export const readExampleKeys = (dir: string): { key: string; optional: boolean }[] => {
  const examplePath = path.join(dir, '.env.example');
  if (!fs.existsSync(examplePath)) return [];
  return parseEnvExample(fs.readFileSync(examplePath, 'utf8')).flatMap((section) =>
    section.keys.map((key) => ({ key: key.key, optional: key.optional })),
  );
};

/** childEnv names from the dispatcher's spawn credentials (e.g. STORAGE_DISPATCHER_SECRET, STORAGE_SECRET). */
const readSpawnCredentialKeys = (dispatcherDir: string | undefined): string[] => {
  if (!dispatcherDir) return [];
  try {
    const file = JSON.parse(fs.readFileSync(path.join(dispatcherDir, 'dispatcher.services.json'), 'utf8')) as {
      services?: { spawn?: { credentials?: { childEnv?: string }[] } }[];
    };
    return (file.services ?? []).flatMap((service) =>
      (service.spawn?.credentials ?? []).flatMap((credential) => (credential.childEnv ? [credential.childEnv] : [])),
    );
  } catch {
    return [];
  }
};

/** Loopback URL of the main gateway for processes on the studio (same port as the hub's MAIN_GATEWAY_URL). */
const loopbackMainGatewayUrl = (): string | undefined => {
  const raw = process.env.MAIN_GATEWAY_URL?.trim();
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return `http://127.0.0.1:${url.port || '3010'}`;
  } catch {
    return undefined;
  }
};

const pick = (declared: Set<string>, values: Record<string, string | undefined>): Record<string, string> =>
  Object.fromEntries(Object.entries(values).filter((entry): entry is [string, string] => Boolean(entry[1]) && declared.has(entry[0])));

/**
 * What the env stage owns per repo (ADR 040): hub wiring keys, the same way the hub owns PORT (ADR 039).
 * Only keys the repo declares in `.env.example` are written. Secrets are never written.
 */
export const buildEnvStagePlan = (ctx: SetupStageContext): EnvStageRepoPlan[] => {
  const dispatcherDir = ctx.dirFor('dispatcher');
  const credentialKeys = readSpawnCredentialKeys(dispatcherDir);
  return ROLES.flatMap((role) => {
    const repo = ctx.entry.repos.find((candidate) => candidate.role === role);
    if (!repo) return [];
    const dir = ctx.dirFor(role);
    const declared = new Set(dir ? readExampleKeys(dir).map((entry) => entry.key) : []);
    const values: Record<EnvStageRole, Record<string, string | undefined>> = {
      storage: {
        STORAGE_SERVICE_NAME: `${ctx.projectId}-storage`,
        STORAGE_BIND_HOST: '127.0.0.1',
      },
      dispatcher: {
        MAIN_GATEWAY_URL: loopbackMainGatewayUrl(),
        MAIN_GATEWAY_PROJECT_ID: ctx.projectId,
        DISPATCHER_SPAWN_ROOTS: ctx.projectRoot,
        DISPATCHER_BIND_HOST: '127.0.0.1',
      },
      express: {
        EXPRESS_GATEWAY_URL: process.env.EXPRESS_GATEWAY_URL?.trim(),
        EXPRESS_GATEWAY_GATE_SECRET: process.env.EXPRESS_GATEWAY_GATE_SECRET?.trim(),
      },
    };
    return [
      {
        role,
        repoName: repo.repoName,
        dir,
        wiring: pick(declared, values[role]),
        managedElsewhere: [...RUNTIME_SECRET_KEYS, ...credentialKeys, 'PORT', 'DATABASE_URL'],
      },
    ];
  });
};
