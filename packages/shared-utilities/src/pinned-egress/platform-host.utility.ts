import { internalHostAllowlist } from '../http-client/internal-hosts.utility';
import { EXTERNAL_ENDPOINT_HOSTS } from '../http-client/request-url.constants';

/**
 * Whether the PLATFORM chose this destination: a host a `*_URL` variable of this deployment names
 * (`internalHostAllowlist`), a third-party endpoint written down in code
 * (`EXTERNAL_ENDPOINT_HOSTS`), or one of the caller's own constants. Those keep the ordinary
 * client, private addresses included. Everything else must go through `pinnedFetch`.
 *
 * The match is on `host` (name AND port): `ollama:9999` is not `ollama:11434`.
 */
export function isPlatformChosenHost(url: URL, ownHosts?: ReadonlySet<string>): boolean {
  return (
    internalHostAllowlist().has(url.host) ||
    EXTERNAL_ENDPOINT_HOSTS.has(url.host) ||
    ownHosts?.has(url.host) === true
  );
}
