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

## Not covered (stays in TD-047)

- Crawl4AI, FlareSolverr and Firecrawl fetch from their own containers: the name is checked before the hand-over and
  the final URL after it, they follow redirects themselves, and their network isolation is the containment
  (ADR-121 §6).
- The proxy steers only a client that uses it. Code execution inside Chromium could open its own socket.
- chat-service, thread, image, audio and file adapters that call a connector's base URL through their own clients are
  not part of TD-047 and still check text only.
