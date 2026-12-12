import { isPlatformChosenHost, pinnedFetch, type PinnedFetchOptions } from '@claw/shared-utilities';

/**
 * The one `fetch` of chat-service's HTTP helpers, for a URL `assertSafeRequestUrl` already accepted.
 *
 * Two kinds of destination reach it (ADR-245, reversed for providers by ADR-283):
 *
 *  - A host THIS DEPLOYMENT chose: a `*_SERVICE_URL` / `*_BASE_URL` variable (Ollama, llama.cpp, the
 *    local speech container, every sibling service) or an `EXTERNAL_ENDPOINT_HOSTS` constant. Those are
 *    legitimate internal targets and keep the ordinary client.
 *  - Anything else: a host an administrator typed into a connector's base URL (or a provider host
 *    written in code). It is resolved ONCE, every answer is checked, and the connection is made to a
 *    checked address only (`pinnedFetch`). Nothing private is reachable, a cloud-metadata address
 *    never is, and a redirect is refused. A DNS answer that changes between the check and the
 *    connection (rebinding) cannot move the call.
 *
 * `pinned` exists for tests of the pinned branch (an injected resolver). Production passes nothing.
 */
export function fetchDeclaredDestination(
  url: URL,
  init: RequestInit,
  pinned: PinnedFetchOptions = {},
): Promise<Response> {
  return isPlatformChosenHost(url)
    ? fetch(url, init)
    : pinnedFetch(url, { ...init, redirect: 'error' }, { allowPrivate: false, ...pinned });
}
