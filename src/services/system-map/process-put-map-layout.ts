import { parseMapLayout, readMapLayout, writeMapLayout } from '../../utils/system-map';
import type { SystemMapLayout } from './types';

/** Replaces the saved arrangement. Reading first makes a damaged file an error instead of overwriting it. */
export const processPutMapLayout = (body: unknown): { layout: SystemMapLayout } | { error: string } => {
  let layout: SystemMapLayout;
  try {
    layout = parseMapLayout(body);
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : 'Invalid layout' };
  }
  const saved = readMapLayout();
  // A tab opened before structures existed does not send them; keep the saved ones.
  if (!(body as Partial<SystemMapLayout>).structures) layout.structures = saved.structures;
  writeMapLayout(layout);
  return { layout };
};
