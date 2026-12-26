import { readMapLayout } from '../../utils/system-map';
import type { SystemMapLayout } from './types';

/** The arrangement saved in `data/system-map/layout.json`. */
export const processGetMapLayout = (): SystemMapLayout => readMapLayout();
