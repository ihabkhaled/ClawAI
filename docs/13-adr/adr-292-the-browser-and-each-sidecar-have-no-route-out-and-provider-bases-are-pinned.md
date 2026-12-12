# ADR-292: The headless browser and each scraper sidecar have no route out, and provider base URLs are pinned

**Status**: Accepted
**Date**: 2026-12-12
**Closes**: the three open parts of TD-047
**Amends**: [ADR-245](adr-245-pinned-outbound-requests.md) (chat-service's provider calls are now pinned),
[ADR-121](adr-121-pluggable-fetch-strategy-layer.md) (one network per sidecar; the browser moved out of research-service)

## Context

ADR-245 pinned the address a request connects to. Three places still checked an address they did not connect to:

1. **research-service's headless Chromium (Patchright).** Its pinning proxy steers only a client that uses it. Code that
   runs inside the page, or inside Chromium, can open its own socket: `fetch` to a private address, a `WebSocket`, a
   WebRTC peer connection, a name that resolves to a private address after the check (DNS rebinding). Request
   interception cannot see those.
2. **The three sidecars (Crawl4AI, FlareSolverr, Firecrawl).** They had no route out except `scraper-egress` (ADR-121,
   2026-12-10), but all of them shared one network, so a browser taken over in one could open a socket to the others
   and to research-service.
3. **chat-service's provider calls.** An administrator types a connector's base URL, and the call went out with the
   ordinary `fetch` after a text-only host check. The 2026-12-03 amendment of ADR-245 left it so, because pinning was
   thought to cost keep-alive and `HTTP_PROXY` support on all chat traffic. The owner reversed that decision on
   2026-12-12.

## Decision

### 1. Chromium runs in its own container with no route out but the guarded proxy

- A new container, `research-browser` (the research-service image, `node dist/browser-server.main.js`, container
  `claw-research-browser`), runs `chromium.launchServer` and nothing else. research-service connects with
  `chromium.connect('ws://research-browser:3300/browser')`; it no longer launches a browser.
- `research-browser` is on one network, `research-browser-link` (`claw-research-browser-link`, 10.213.83.0/24,
  `internal`, `gateway_mode_ipv4: isolated`, no host address), shared only with research-service and `scraper-egress`.
  It has no `env_file`, no secret, no published port, `cap_drop: ALL`, `no-new-privileges`, a `noexec` tmpfs and its only
  variable is `HEADLESS_EGRESS_PROXY`. A socket opened by anything in that container has no route to a private,
  loopback, link-local, metadata or Docker-host address: **the network refuses it, not the browser's settings.**
- The one way out is the same `scraper-egress` proxy as the sidecars. It resolves every name itself, refuses private,
  loopback, link-local and reserved addresses on every hop, and allows ports 80 and 443 only.
- Launch options add a second layer: `proxy` (bypass `<-loopback>` emptied), `--host-resolver-rules=MAP * ~NOTFOUND,
EXCLUDE <proxy host>` (the browser resolves no name itself, so rebinding has nothing to rebind), WebRTC
  `disable_non_proxied_udp` flags, `--disable-background-networking`.
- **Behaviour change.** The headless tier can no longer read a private host (a `RESEARCH_DOMAIN_ALLOWLIST` host
  included) and only ports 80 and 443. `assertDestinationAllowed` always runs with `allowPrivate: false`. The built-in
  tiers (plain, impit) are unchanged.

### 2. One network per sidecar

`scraper-crawl4ai` (10.213.80.0/24), `scraper-flaresolverr` (10.213.81.0/24), `scraper-firecrawl` (10.213.82.0/24,
`firecrawl-api` and `firecrawl-playwright`, which genuinely talk to each other; `firecrawl-api` is also on
`firecrawl-data`). Each is `internal`, isolated, and has `scraper-egress` at a fixed `.2` address; each sidecar's `dns:`
is its network's `.2`. research-service is on all four. A sidecar reaches no other sidecar, by name or by address.
`scraper-egress` is now always on (no profiles), because the browser depends on it. The old shared network
`claw-scrapers-internal` (10.213.77.0/24) is gone from compose.

The reverse direction (a sidecar or the browser reaching research-service, which they share a network with) cannot be
removed: Docker networks are two-way and research-service has to call them. Its routes need a token. Accepted.

### 3. Provider base URLs are pinned (reverses the 2026-12-03 decision)

All of chat-service's HTTP helpers (`httpRequest`, `httpStream`, `httpReadBinaryBase64`, `httpPostBinary`,
`httpStreamBinary`) end in one function, `fetchDeclaredDestination` (`common/utilities/declared-destination-fetch.utility.ts`):

- A host this deployment chose (`isPlatformChosenHost`: a `*_SERVICE_URL` / `*_BASE_URL` / `*_API_URL` / `*_ENDPOINT`
  variable, or `EXTERNAL_ENDPOINT_HOSTS`) keeps the ordinary `fetch`. That is how Ollama, llama.cpp, the local speech
  container and every sibling service stay reachable at private addresses: the existing internal-host allowlist.
- Any other host (a connector base an administrator typed, or a provider's own host: `generativelanguage.googleapis.com`,
  `api.openai.com`, `ollama.com`) goes through `pinnedFetch` with `allowPrivate: false`: resolved once, every answer
  checked, the connection made to a checked address only, nothing private, cloud metadata never, a redirect refused, no
  environment proxy.

An administrator-set base that names a private address is now refused. To reach a private provider (a self-hosted
OpenAI-compatible server), name it in a `*_BASE_URL` variable of chat-service: the deployment, not an admin screen,
decides.

## Consequences

- Provider traffic opens a new connection per call (no keep-alive) and ignores `HTTP_PROXY` for hosts no variable
  names. Measured on the dev stack: a real Ollama Cloud chat and stream go through the pin and answer normally.
  The name lookup (at most 5 s) happens before the request's own timeout starts.
- The residual: an administrator can still name a host that a `*_SERVICE_URL` variable also names (an internal service
  at its own port). That host is on the allowlist by design; the call still carries only the provider shape.
- Unit specs of provider code replace `fetch` for fake hosts. `src/__tests__/setup/declared-destination-fetch.setup.ts`
  makes the pinned branch use that `fetch`; `declared-destination-fetch.utility.spec.ts` restores the real module and
  proves the pinning (private literal, name resolving to a private address, mixed answers, metadata, redirect, every
  helper) and the allowed paths (platform-chosen local runtime, pinned public-style host).
- The browser's reply is no longer subject to a check by research-service alone: a bug in Chromium that opens a socket
  reaches nothing.

## Rollout

- Deploy: the compose change adds `research-browser`, three networks and `scraper-egress` without profiles. The new
  networks have new names, so nothing is renamed in place (2026-12-11's outage was a rename). Sidecars are recreated
  once (they change network) and are unavailable for that moment; research-service falls to the built-in tiers and
  reports `degraded`, never down.
- Clean-up on a host that ran the old stack, after the deploy: `docker network rm claw-scrapers-internal` (it is empty
  and unused; compose does not know it any more).
- `HEADLESS_EGRESS_PROXY` is set by compose only (not in `.env`). The browser container needs no database or secret.

## Proof

- `tools/__tests__/egress-isolation-network.test.mjs` (network membership, subnets, one group per sidecar, no secret in
  the browser, scraper-egress always on, constants in step with compose).
- `scripts/qa/headless-browser-isolation-proof.mjs` (real containers: a page served to the real browser tries `fetch`,
  `WebSocket`, a DNS-rebinding name and WebRTC against a canary on the internal side; raw sockets from the browser
  container to the canary, metadata, public IPs, the Docker host and the other sidecars; the canary records nothing).
- `scripts/qa/egress-isolation-proof.mjs` (each sidecar cannot reach the canary, metadata or its neighbours).
- `declared-destination-fetch.utility.spec.ts` (provider pinning, allowed and denied).
