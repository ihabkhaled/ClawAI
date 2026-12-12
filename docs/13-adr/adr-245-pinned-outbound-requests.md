# ADR-245: A URL the platform did not choose is resolved, checked and pinned

- Status: Accepted (2026-12-01). Built and tested on the dev stack; not deployed.
- Reason: TD-047. The outbound address checks read the URL text. A public-looking name that resolved to a private or
  metadata address passed, and where a check did resolve the name, the client resolved it again to connect (DNS
  rebinding).
- QA: [pinned-outbound-requests](../qa-evidence/2026-12-01-pinned-outbound-requests.md).
- Rule: [rules/21](../../rules/21-security-and-secrets.md), "Outbound requests to a URL the platform did not choose".

## Context

1. `assertSafeRequestUrl` is synchronous and judges the host it is given. connector-service provider-definition
   links, image-service provider media links and workspace-service configured bases had text checks only.
2. research-service already pinned its plain fetches, and plugin-service pins everything it sends. Three other
   research tiers (impit, headless Chromium, the sidecars) and workspace-service's download hop checked DNS and
   then let another client resolve again.
3. The existing pinned requests (research `pinnedFetch`, live `pinnedGet`) passed a pinned `lookup` to Node's
   **default agent**. Node 24 keeps its sockets alive and hands one back for the same host and port **without
   calling `lookup`**, so a socket any other client opened carried the "pinned" request to an address nobody had
   checked. With `NODE_USE_ENV_PROXY` the same agent sends the request to a proxy that resolves the name itself.
   Both were reproduced with a failing spec before the fix.

## Decision

One module, `packages/shared-utilities/src/pinned-egress/`:

| Export                     | What it does                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `resolveApprovedAddresses` | Resolves once, judges every answer with the shared `network-address` table. One bad answer refuses all |
| `sendPinnedRequest`        | One request to approved addresses, `agent: false`, `Host` from the URL, no environment proxy           |
| `pinnedFetch`              | `fetch` for such a URL: the above for the first request and **every redirect hop**                     |
| `startPinnedEgressProxy`   | A loopback forward proxy with the same judgement, for clients with no `lookup` hook                    |
| `isPlatformChosenHost`     | A `*_URL` host of the deployment, a code constant, or the caller's own constants                       |

Rules:

- **Platform-chosen destinations are untouched.** `*_SERVICE_URL` / `*_BASE_URL` hosts (local Ollama, internal
  services) and code constants keep the ordinary client, private addresses included. `assertSafeRequestUrl` and its
  allow-list did not change.
- **Administrator-configured bases** (a connector's `baseUrl`, a self-hosted GitLab) may be private on purpose.
  Cloud metadata is refused on every resolved answer, in every spelling. That table includes the AWS ECS and EKS
  credential addresses and Google's IPv6 metadata address, which sit in ranges `allowPrivate` otherwise admits.
- **Public-only destinations** (a link in a provider's answer, a download redirect, a provider definition's base
  while a connector still uses it) refuse every private and reserved address, mapped, NAT64 and 6to4 IPv6 included.
- A redirect is refused by default. Followed hops are re-judged; `Authorization`, `Cookie` and
  `Proxy-Authorization` are dropped when the origin changes.

Wiring:

| Where                                | Policy                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------- |
| research `pinnedFetch`               | Sends through `sendPinnedRequest` (fixes the pooled socket)               |
| research impit tier and robots retry | Through the loopback proxy (`proxyUrl`)                                   |
| research headless Chromium           | Through the loopback proxy, `<-loopback>` bypass removed, WebRTC UDP off  |
| workspace `guardedFetch`             | Pinned (private allowed) unless the host is platform-chosen               |
| workspace download redirect hop      | Pinned, public only, https, no headers                                    |
| connector `http.utility`             | Same as workspace; provider-definition base is public only                |
| image dall-e, Grok and Veo downloads | Pinned; public only (Veo may be private on the connector's own base host) |
| live `pinnedGet`                     | `agent: false` (it keeps its own helper; the tunnel path is unchanged)    |

A research host on `RESEARCH_DOMAIN_ALLOWLIST` may be private in the proxy too, as in the other tiers.

## Consequences

- Pinned calls open a new connection each time (no keep-alive). They are administrator-configured or response-supplied
  destinations: model sync, health checks, self-hosted tools and media downloads.
- Pinned calls ignore `HTTP_PROXY`. No deployment of ours sets one. A deployment that must reach a provider through a
  proxy names that host in a `*_URL` variable, which keeps the ordinary client.
- An administrator-configured name that does not resolve now fails with "did not resolve to any address".
- The Veo download can no longer reach another host of the deployment through a provider's link.
- A media download is capped at 256 MB (the video module already refuses clips over 40 MB).
- A pinned request keeps `fetch`'s behaviour where callers rely on it: its default `User-Agent` and `Accept`, the
  signal's reason on a body read, and a five-minute idle timeout when the caller set no deadline.
- The proxy relays a site's status and headers, so one it cannot send answers 502. An unasked `101` is refused by the
  proxy and by `sendPinnedRequest`.

## Rejected

- **An `undici` dispatcher with a custom `connect.lookup`.** It adds a dependency that must track Node's bundled
  copy, and the proxy tier would still be needed.
- **Resolving before `fetch` and trusting the answer.** `fetch` resolves again: the gap this closes.
- **Pinning inside `assertSafeRequestUrl`.** It is synchronous and guards platform-chosen hosts, which need no pin.
- **Binding the proxy to a network interface so the sidecars could use it.** An open forwarder on an internal network
  needs its own container and network boundary (as Highlight Studio's worker has). Not done here.

## Amendment 2026-12-03 (wave 7, D1): the sidecars, chat-service and connector-service

QA: [pinning-and-ollama-timeout](../qa-evidence/2026-12-02-pinning-and-ollama-timeout.md).

### What leaves research-service for a sidecar

| Request                                                                  | Goes to                                                                                                             | Carries                                                                                                  |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `POST /crawl` (Crawl4AI), `/v1` (FlareSolverr), `/v2/scrape` (Firecrawl) | the sidecar's own address (`SIDECAR_DEFAULT_BASE_URL`: `crawl4ai:11235`, `flaresolverr:8191`, `firecrawl-api:3002`) | the page URL (`target.href`), render options; Crawl4AI also `Authorization: Bearer <CRAWL4AI_API_TOKEN>` |
| health `GET` (`/health`, `/`)                                            | the same address                                                                                                    | nothing                                                                                                  |

The page itself is fetched by the sidecar, inside its own container, with its own redirects and sub-requests.

### Closed from research-service's side

- **The sidecar's address is a constant.** `resolveSidecarBaseUrl` takes `FetchStrategyConfig.publicConfig.baseUrl` only
  when its origin (scheme, host, port) is the constant's. Before, an administrator-written row (`PATCH
/research/fetch-strategies/<KIND>`) could name any http(s) host that was not a metadata literal: that host received
  every page URL a user or a model asked for, and Crawl4AI's Bearer token, and a name resolving to metadata or to the
  network's inside was reached with a text check only. Seen failing first: 15 cases in `sidecar-egress-guard.spec.ts`.
  The adapters and the health probe both use it; a refused row is a failed attempt (or a DOWN sidecar), with fixed text.
- **Proved, unchanged:** the page URL is judged before anything is handed over (syntax, then every resolved answer:
  private, loopback, metadata in every spelling, mapped, NAT64 and 6to4 IPv6, embedded credentials, non-http schemes,
  decimal and hex IPv4); only Crawl4AI's own address gets its token; the reply is capped at 8 MiB and by the caller's
  deadline; the request to the sidecar never follows a redirect; the final URL the sidecar reports is judged again.

### Not closable here (stays in TD-047)

_The network isolation below was built on 2026-12-10
([ADR-121 amendment](adr-121-pluggable-fetch-strategy-layer.md)); the text is kept as the state of that day._

- **The window between our one DNS check and the sidecar's own lookup** (rebinding), and every redirect hop or
  sub-resource the sidecar fetches itself. The page URL cannot be replaced by an address: https certificates are for
  names. When the final URL fails the check the blind request has already been made.
- **Network isolation is missing, and it is the real containment.** `claw-scrapers` is a plain bridge: internet egress,
  the host's gateway (any service the host publishes on `0.0.0.0`) and, on a cloud VM, the metadata address through
  that route. It has no `internal: true`, no isolated gateway mode and no egress proxy container, unlike the Highlight
  worker's boundary (ADR-237). The fix is that pattern: the three sidecars on an internal network whose only exit is a
  proxy container with the private-range and metadata refusal, and each sidecar configured to use it (FlareSolverr's
  `proxy` request field, Crawl4AI's browser proxy settings, Firecrawl's `PROXY_SERVER`). Not done: it changes the compose
  files and the containers, which this track may not.
- Closed by ADR-292: the browser has no route except the guarded proxy.

### chat-service

**Reversed 2026-12-12 ([ADR-292](adr-292-the-browser-and-each-sidecar-have-no-route-out-and-provider-bases-are-pinned.md)).**
The decision of 2026-12-03 was that provider calls (chat completions and streams, speech, binary reads) went out with
the ordinary `fetch` to a connector's base URL, which an administrator typed, because pinning was thought to cost
keep-alive and `HTTP_PROXY` support on all chat traffic. The owner reversed it. Now every helper in
`common/utilities/http-client.utility.ts` ends in `fetchDeclaredDestination`: a host the deployment chose
(`isPlatformChosenHost`: Ollama, llama.cpp, the local speech container, sibling services, the constant list) keeps the
ordinary client; every other host goes through `pinnedFetch` with `allowPrivate: false` and no redirect. The cost
(a new connection per call, no environment proxy for those hosts) is accepted.

### connector-service

Nothing to change: every adapter, the model-visibility lookup and the credit-headroom read already go through
`common/utilities/http.utility.ts` (this ADR, first version). `outbound-call-sites.spec.ts` now fails if a raw client is
added anywhere else.

### Consequences of the amendment

- A sidecar configuration row that names another address is ignored by failing. Check `fetch_strategy_configs` before
  deploy: the seed, and every row so far, hold the constant.

## Amendment 2026-12-11: connector bases in image-service and file-service

Until now these sent the connector's API key, and file-service the user's recording, to an administrator-typed base
after a text check only.

| Where                                                                    | How                                                                  |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| image-service `httpGet` / `httpPost` (image, edit, video, speech, music) | The wrapper pins every call; no adapter changed                      |
| file-service OpenAI and Gemini transcription adapters                    | Each spreads `pinnedAxiosConfig(url)` into its `httpPost` config     |
| thread-generation-service                                                | Nothing to do: it reads no connector base, only calls other services |

**`pinnedAxiosConfig(url)`** (new, same module). A platform-chosen host gets `{}`. Any other host is resolved once
with `allowPrivate: true` (a connector base may be private, metadata never), and the request gets fresh `http` /
`https` agents with the pinned `lookup`, `proxy: false` and `maxRedirects: 0`. A refusal is thrown before anything is
sent; an unresolvable name carries `code: 'ENOTFOUND'`.

**Why not `pinnedFetch` here.** These callers use axios, and their failure classifiers and billing read its
`response.status`, `response.data` and `code`. Replacing the client would mean rewriting all of them. A refusal has no
timeout or connection-lost code, so file-service books no provider cost for a call that was never sent.

**Consequences.** As above: a new connection per call and no `HTTP_PROXY` for a host no `*_URL` variable names. That
includes the providers' own default hosts (`generativelanguage.googleapis.com`, `api.openai.com`): neither a variable
nor the constant list names them. A live Gemini speech call and transcription went through the pin on the dev stack.
`STABLE_DIFFUSION_URL` ends in none of the platform suffixes, so local Stable Diffusion calls go through the pin too
(private is allowed, so they still connect). The name lookup (at most 5 s) happens before the request's own timeout
starts.

## Not covered (stays in TD-047)

- Crawl4AI, FlareSolverr and Firecrawl fetch from their own containers: see the amendment above. Their network
  isolation is the containment (ADR-121 §6); since 2026-12-10 it is an internal network behind a guarded proxy.
- Nothing is left open. Chromium moved into its own container with no route out (ADR-292), each sidecar has its own
  network (ADR-292), and chat-service's provider calls are pinned (ADR-292, which reverses the amendment of 2026-12-03).
  connector-service, image-service and file-service transcription are covered.
