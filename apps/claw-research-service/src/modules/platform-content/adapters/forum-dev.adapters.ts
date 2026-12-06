import type { PlatformContentAdapter } from '../types/platform-content.types';
import { devToAdapter } from './forum-devto.adapters';
import { githubAdapter, githubGistAdapter } from './forum-github.adapters';
import { gitlabAdapter } from './forum-gitlab.adapters';
import { hackerNewsAdapter } from './forum-hackernews.adapters';
import { hashnodeAdapter } from './forum-hashnode.adapters';
import { KNOWN_BLOCKED_ADAPTERS } from './forum-known-blocked.adapters';
import { lobstersAdapter } from './forum-lobsters.adapters';
import { stackExchangeAdapter } from './forum-stackexchange.adapters';
import { steamAdapter } from './forum-steam.adapters';
import { wikimediaCommonsAdapter, wikipediaAdapter } from './forum-wikimedia.adapters';

/**
 * Forum, developer and reference adapters (ADR-271). Public APIs only; none of them is host-agnostic
 * (no Discourse: an open host list would be an SSRF hole).
 */
export const FORUM_DEV_ADAPTERS: readonly PlatformContentAdapter[] = [
  githubAdapter,
  githubGistAdapter,
  gitlabAdapter,
  stackExchangeAdapter,
  hackerNewsAdapter,
  lobstersAdapter,
  devToAdapter,
  hashnodeAdapter,
  wikipediaAdapter,
  wikimediaCommonsAdapter,
  steamAdapter,
  ...KNOWN_BLOCKED_ADAPTERS,
];
