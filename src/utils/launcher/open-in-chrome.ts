import { spawnSync } from 'child_process';

import { timedSync } from '../activity';

/**
 * Open a URL in Google Chrome (macOS). Returns whether `open` succeeded.
 */
export const openInChrome = (url: string): boolean => {
  console.log('🚀 [launcher.openInChrome] Opening URL in Chrome', { url });
  const result = timedSync('open Chrome', url, () => spawnSync('open', ['-a', 'Google Chrome', url], { stdio: 'ignore' }));
  const ok = result.status === 0;
  if (!ok) {
    console.error('❌ [launcher.openInChrome] open exited non-zero', {
      url,
      status: result.status,
      error: result.error?.message,
    });
  }
  return ok;
};
