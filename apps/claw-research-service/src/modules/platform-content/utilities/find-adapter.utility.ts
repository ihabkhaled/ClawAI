import type { PlatformContentAdapter, PlatformContentMatch } from '../types/platform-content.types';

/** The first adapter that recognises the URL. An adapter that throws in `match` is skipped, never trusted. */
export function findAdapter(
  adapters: readonly PlatformContentAdapter[],
  url: URL,
): { adapter: PlatformContentAdapter; match: PlatformContentMatch } | null {
  for (const adapter of adapters) {
    try {
      const match = adapter.match(url);
      if (match !== null) {
        return { adapter, match };
      }
    } catch {
      continue;
    }
  }
  return null;
}
