import { vi } from 'vitest';

import { PlatformContentBlockedReason } from '../../enums/platform-content-blocked-reason.enum';
import type {
  PlatformContentAdapter,
  PlatformContentBlocked,
  PlatformContentContext,
  PlatformContentReadResult,
} from '../../types/platform-content.types';
import { findAdapter } from '../../utilities/find-adapter.utility';
import { FORUM_DEV_ADAPTERS } from '../forum-dev.adapters';

export type Reply = unknown | PlatformContentBlocked;

export function refusal(reason: PlatformContentBlockedReason): PlatformContentBlocked {
  return { blocked: true, reason, message: 'refused' };
}

/** Fake `fetchPublic`: answers by URL prefix, refuses hosts outside `hosts`, records every URL. */
export function fakeContext(
  adapter: PlatformContentAdapter,
  routes: Record<string, Reply | ((url: string) => Reply)>,
  seen: string[] = [],
): PlatformContentContext {
  return {
    signal: new AbortController().signal,
    fetchPublic: vi.fn(async (url: string) => {
      seen.push(url);
      if (!adapter.hosts.includes(new URL(url).hostname)) {
        throw new Error(`host not allowed: ${url}`);
      }
      const entry = Object.entries(routes).find(([prefix]) => url.startsWith(prefix));
      if (entry === undefined) {
        return refusal(PlatformContentBlockedReason.NOT_FOUND);
      }
      const route = entry[1];
      const reply = typeof route === 'function' ? route(url) : route;
      if (typeof reply === 'object' && reply !== null && 'blocked' in reply) {
        return reply as PlatformContentBlocked;
      }
      return { text: typeof reply === 'string' ? reply : JSON.stringify(reply), url };
    }),
  };
}

export function adapterFor(raw: string): { adapter: PlatformContentAdapter; id: string } | null {
  const found = findAdapter(FORUM_DEV_ADAPTERS, new URL(raw));
  return found === null ? null : { adapter: found.adapter, id: found.adapter.id };
}

export async function readVia(
  raw: string,
  routes: Record<string, Reply | ((url: string) => Reply)>,
  seen: string[] = [],
): Promise<PlatformContentReadResult> {
  const found = findAdapter(FORUM_DEV_ADAPTERS, new URL(raw));
  if (found === null) {
    throw new Error(`no adapter for ${raw}`);
  }
  return found.adapter.read(found.match, fakeContext(found.adapter, routes, seen));
}
