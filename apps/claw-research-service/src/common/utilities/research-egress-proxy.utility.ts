import { type PinnedEgressProxy, startPinnedEgressProxy } from '@claw/shared-utilities';

import { AppConfig } from '../../app/config/app.config';
import type { ResearchEgressProxySeam } from '../types/research-egress-proxy.types';
import { isHostExplicitlyAllowlisted } from './url-safety.utility';

/**
 * The one pinned egress proxy of this process (ADR-245), for the two clients that resolve names
 * themselves: the TLS-impersonating client and the headless browser. Everything they open
 * through it (each redirect hop, subresource and WebSocket included) is resolved and judged
 * there and connected to the checked address. A host on the operator's
 * `RESEARCH_DOMAIN_ALLOWLIST` may be private, as elsewhere in this service; a cloud-metadata
 * address never.
 *
 * It listens on loopback only. A start that fails fails the fetch: there is no unproxied path.
 */
let proxy: Promise<PinnedEgressProxy> | null = null;

function mayBePrivate(hostname: string): boolean {
  const authority = hostname.includes(':') ? `[${hostname}]` : hostname;
  return isHostExplicitlyAllowlisted(
    `http://${authority}/`,
    AppConfig.get().RESEARCH_DOMAIN_ALLOWLIST,
  );
}

async function startedUrl(): Promise<string> {
  proxy ??= startPinnedEgressProxy({ allowPrivate: mayBePrivate });
  try {
    const running = await proxy;
    return running.url;
  } catch (error: unknown) {
    proxy = null;
    throw error;
  }
}

export async function stopResearchEgressProxy(): Promise<void> {
  const starting = proxy;
  proxy = null;
  if (starting !== null) {
    const running = await starting;
    await running.close();
  }
}

/** Tests replace `url`; production never does. */
export const researchEgressProxy: ResearchEgressProxySeam = { url: startedUrl };
