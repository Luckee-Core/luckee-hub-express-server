import fs from 'fs';
import path from 'path';

import type { HubLocalConfig, ProjectLocalEntry, ProjectRegistryEntry } from '../../services/projects/types';
import { readLocalConfig } from './read-local-config';
import { writeLocalConfig } from './write-local-config';

/**
 * One-time copy of registry-only fields into hub.local.json, then remove the committed catalog.
 */
export const migrateRegistryToLocalIfPresent = (hubRoot: string): void => {
  const registryPath = path.join(hubRoot, 'data', 'projects.registry.json');
  if (!fs.existsSync(registryPath)) {
    return;
  }

  const raw = fs.readFileSync(registryPath, 'utf8');
  const registry = JSON.parse(raw) as ProjectRegistryEntry[];
  const config = readLocalConfig(hubRoot);
  const projects = { ...(config.projects ?? {}) };

  for (const entry of registry) {
    const targetId = entry.codeControl?.softwareSystemId ?? entry.id;
    const existing = projects[targetId] ?? projects[entry.id] ?? {};
    const storageRepo = entry.repos.find((repo) => repo.role === 'storage');
    const merged: ProjectLocalEntry = {
      ...existing,
      ...(entry.webOpenPath ? { webOpenPath: entry.webOpenPath } : {}),
      ...(entry.supabase ? { supabase: entry.supabase } : {}),
      ...(storageRepo?.startWithRun ? { storageStartWithRun: true } : {}),
    };

    const legacyPorts = buildPortsFromRegistryRepos(entry);
    if (Object.keys(legacyPorts).length > 0) {
      merged.ports = { ...merged.ports, ...legacyPorts };
    }

    projects[targetId] = merged;

    if (entry.id !== targetId && projects[entry.id]) {
      projects[targetId] = { ...projects[targetId], ...projects[entry.id] };
      delete projects[entry.id];
    }
  }

  writeLocalConfig(hubRoot, { ...config, projects });
  fs.renameSync(registryPath, `${registryPath}.migrated`);
  console.log('✅ Migrated projects.registry.json into hub.local.json and renamed catalog to .migrated');
};

const buildPortsFromRegistryRepos = (
  entry: ProjectRegistryEntry,
): NonNullable<ProjectLocalEntry['ports']> => {
  const ports: NonNullable<ProjectLocalEntry['ports']> = {};
  for (const repo of entry.repos) {
    if (repo.role === 'storage' && repo.defaultApiPort) {
      ports.storage = repo.defaultApiPort;
    }
    if (repo.role === 'express' && repo.defaultApiPort) {
      ports.express = repo.defaultApiPort;
    }
    if ((repo.role === 'web' || repo.role === 'console') && repo.defaultWebPortStart) {
      ports.web = repo.defaultWebPortStart;
    }
    if (repo.role === 'dispatcher' && repo.defaultApiPort) {
      ports.dispatcher = repo.defaultApiPort;
    }
    if (repo.role === 'dispatcher-web' && repo.defaultWebPortStart) {
      ports['dispatcher-web'] = repo.defaultWebPortStart;
    }
  }
  return ports;
};