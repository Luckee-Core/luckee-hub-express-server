import fs from 'fs';
import path from 'path';

const PORT_LINE = /^PORT=.*$/m;

/**
 * Hub owns ports (ADR 039): write the port Hub assigned into the repo's `.env` before starting it.
 * Some repos load `.env` with override, or read PORT from the file on purpose, so an exported
 * `PORT` alone can lose. `.env.local` is updated only when it already sets PORT.
 */
export const writeHubPortToEnv = (repoDir: string, port: number): void => {
  const envPath = path.join(repoDir, '.env');
  const envContent = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  const envLine = `PORT=${port}`;
  const nextEnv = PORT_LINE.test(envContent)
    ? envContent.replace(PORT_LINE, envLine)
    : envContent.trimEnd()
      ? `${envContent.trimEnd()}\n${envLine}\n`
      : `${envLine}\n`;
  if (nextEnv !== envContent) {
    fs.writeFileSync(envPath, nextEnv);
    console.log('✅ [projects.writeHubPortToEnv] Set PORT in .env', { repoDir, port });
  }

  const localPath = path.join(repoDir, '.env.local');
  if (!fs.existsSync(localPath)) {
    return;
  }
  const localContent = fs.readFileSync(localPath, 'utf8');
  if (!PORT_LINE.test(localContent)) {
    return;
  }
  const nextLocal = localContent.replace(PORT_LINE, envLine);
  if (nextLocal !== localContent) {
    fs.writeFileSync(localPath, nextLocal);
    console.log('✅ [projects.writeHubPortToEnv] Set PORT in .env.local', { repoDir, port });
  }
};
