/**
 * Expected publicly-listening ports on the production host.
 *
 * Source: docs/11-runbooks/runbook-production-host-hardening.md, section 1
 * ("Only 22, 80 and 443 are public") — `claw-docker-firewall.sh` / `claw-host-firewall.sh`
 * drop everything else on `eth0`, and the compose files bind internal ports (databases,
 * message brokers, admin UIs) to `127.0.0.1`. A port bound only to loopback is not a
 * public listener and is never flagged by this watcher regardless of this list
 * (see `isLoopbackAddress` in `net-utils.ts`).
 *
 * Edit this file to change the default allow-list for this host. `index.ts` also
 * accepts an `expectedPorts` override at call time (e.g. from a future admin setting),
 * but the file stays the single source of truth for "what does a fresh host expect".
 */
export const EXPECTED_OPEN_PORTS: readonly number[] = [22, 80, 443];

/**
 * Ports that are expected ONLY while one named process holds them. 2224 is the hosting provider's
 * (GoDaddy) required agent. Any other process on it, or an unreadable owner, is still reported.
 */
export const PROCESS_BOUND_PORTS: ReadonlyMap<number, string> = new Map([[2224, 'nydus-ex-api']]);
