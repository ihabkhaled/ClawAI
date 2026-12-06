import { vi } from 'vitest';

import type {
  PlatformContentAdapter,
  PlatformContentBlocked,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../../types/platform-content.types';
import { findAdapter } from '../../utilities/find-adapter.utility';
import { SOCIAL_API_ADAPTERS } from '../social-api.adapters';

export type Responder = (url: string) => string | PlatformContentBlocked;

/** Like the real context: a host outside the adapter's `hosts` is refused, never sent. */
export function contextFor(
  adapter: PlatformContentAdapter,
  respond: Responder,
  seen: string[],
): PlatformContentContext {
  return {
    signal: new AbortController().signal,
    fetchPublic: vi.fn(async (url: string) => {
      seen.push(url);
      if (!adapter.hosts.includes(new URL(url).hostname)) {
        throw new Error('PlatformHostRefusedError');
      }
      const answer = respond(url);
      return typeof answer === 'string' ? { text: answer, url } : answer;
    }),
  };
}

export function matchSocial(
  raw: string,
): { adapter: PlatformContentAdapter; match: PlatformContentMatch } | null {
  return findAdapter(SOCIAL_API_ADAPTERS, new URL(raw));
}

export async function readSocial(
  raw: string,
  respond: Responder,
  seen: string[] = [],
): Promise<PlatformContentReadResult> {
  const found = matchSocial(raw);
  if (found === null) {
    throw new Error(`no adapter for ${raw}`);
  }
  return found.adapter.read(found.match, contextFor(found.adapter, respond, seen));
}

export function adapterIdFor(raw: string): string | null {
  return matchSocial(raw)?.adapter.id ?? null;
}
