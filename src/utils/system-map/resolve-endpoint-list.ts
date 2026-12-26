import type { SystemMapEndpoint, SystemMapEndpointList } from '../../services/system-map/types';

type ResolveEndpointListInput = {
  hasDispatcher: boolean;
  live: SystemMapEndpoint[] | undefined;
  liveFetchedAt: string | null;
  lastSeen: { seenAt: string; items: SystemMapEndpoint[] } | undefined;
  fromCode: SystemMapEndpoint[] | undefined;
  readFromCodeAt: string;
  liveError: string | null;
};

/** Picks the best endpoint list: live, then last seen, then code. Never reports an unknown list as empty. */
export const resolveEndpointList = (input: ResolveEndpointListInput): SystemMapEndpointList => {
  if (input.live && input.live.length > 0) {
    return { source: 'live', seenAt: input.liveFetchedAt, items: input.live, note: null };
  }
  if (input.lastSeen) {
    return { source: 'last-seen', seenAt: input.lastSeen.seenAt, items: input.lastSeen.items, note: input.liveError };
  }
  if (input.fromCode) {
    return { source: 'code', seenAt: input.readFromCodeAt, items: input.fromCode, note: input.liveError };
  }
  if (!input.hasDispatcher) {
    return { source: 'none', seenAt: null, items: [], note: null };
  }
  return { source: 'unknown', seenAt: null, items: [], note: input.liveError };
};
