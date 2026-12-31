# 21 — Security and Secrets

## Purpose

Secrets stay server-side and encrypted; input is validated and bounded; every
service ships the same hardening. Security in ClawAI is layered and uniform — one
service that skips a layer weakens the whole stack.

## Applies to

All services (especially `auth`, `connector`, `file`, `workspace`, `agent`), the
frontend, and `infra/`.

## Mandatory rules

1. **Secrets never reach the frontend and never hit a log.** API keys, tokens,
   passwords, refresh tokens, and encrypted config are stripped from every response
   and redacted in every log (see [19](19-logging-observability-and-redaction.md)).
2. **Encrypt at rest.** Connector credentials use AES-256-GCM (`encryptedConfig`);
   `ENCRYPTION_KEY` is 64 hex chars. Passwords use argon2. Decryption happens only
   in the owning service/adapter, never returned in plaintext.
3. **Validate and bound all input** with Zod, including `.max()` on strings/arrays
   (see [11](11-dtos-and-validation.md)) — the first defense against injection/flooding.
4. **No raw SQL** (Prisma only) and **strict equality** everywhere — mitigates
   injection and coercion bugs.
5. **File uploads run the 4-check pipeline** (`FileSecurityManager`): ClamAV scan,
   magic-byte MIME validation, filename/extension validation, ZIP-bomb detection.
   Failed checks → HTTP 422 with reason codes; ClamAV down → fail-safe reject.
   This is not limited to the upload route: every byte a user hands us is cleared the
   same way before it is used ([rules/73](73-every-byte-a-user-hands-us-is-scanned-before-use.md)).
6. **Rate limiting + Helmet on every service** (`@nestjs/throttler`, configurable
   `THROTTLE_TTL/LIMIT`); SSE endpoints `@SkipThrottle()` (long-lived).
7. **TLS end-to-end in local/prod** via mkcert — browser → nginx → services all
   HTTPS with verification; `NODE_EXTRA_CA_CERTS` trusts the local CA. A new
   service's docker hostname is appended to the `install-tls` `HOSTS` array.
8. **Auth enforced everywhere** — the shared guard stack, RBAC, and entitlements
   (see [16](16-authentication-and-authorization.md)); internal endpoints require the service token.

## Outbound requests to a URL the platform did not choose

A destination is **platform-chosen** only when a `*_URL` variable of the deployment names it or it is a constant in code
(`isPlatformChosenHost`). Every other URL (a link in a provider's answer, a redirect target, a base URL typed into an
admin screen) goes through `@claw/shared-utilities` `pinned-egress/`
([ADR-245](../docs/13-adr/adr-245-pinned-outbound-requests.md)):

- Use `pinnedFetch`. A client with no `lookup` hook (a browser, impit) goes through `startPinnedEgressProxy`.
- An axios call to a connector base spreads `await pinnedAxiosConfig(url)` AFTER its own config (axios keeps its error
  shapes). It allows private addresses, so never use it for a URL taken from a response.
- `allowPrivate` is `true` only for a destination somebody who may do so made private on purpose (a connector base, a
  self-hosted GitLab, an operator's domain allow-list). A response-supplied URL is never private. Metadata is never
  allowed.
- A text check (`assertSafeRequestUrl`, `isPublicUrlHost`) is an early refusal, never the whole guard: it does not see
  where a name resolves. Resolving first and then calling `fetch` is not a pin: `fetch` resolves again.
- A pinned `lookup` handed to `http.request` needs `agent: false`. The default agent reuses a kept-alive socket without
  calling `lookup`, and can route through an environment proxy.
- A hand-built client or proxy settles on every answer: an unasked `101` raises `upgrade` (no response, no error), and
  a status or header relayed with `writeHead` can throw inside a callback and end the process. Give it an idle
  timeout, apply the caller's signal to the body too, and close the socket when the body is cancelled.
- Prove a new path with a fake resolver and loopback servers: a private answer, a metadata answer, a second answer that
  differs (rebinding), a redirect and IPv6. No test resolves or contacts a third party.

9. **Ask for a key to be replaced only when it really left the machine** (pushed, posted, or in a shared log), and show the evidence.
   Otherwise remove it, say so in one line, and move on (owner, 2026-12-06).

## Prohibited patterns

- A new `fetch`, axios or `http.request` call to a URL the platform did not choose that bypasses `pinned-egress/`.
- Returning `encryptedConfig`, `passwordHash`, `refreshToken`, or tokens in an API response.
- Storing a plaintext credential, or logging a decrypted secret.
- Skipping the upload security pipeline for "trusted" files, or taking user bytes on a route the rule 73 guard does not list.
- Adding a new service without its `install-tls` SAN entry (breaks inter-service TLS).

## Correct pattern

```ts
// connector responses map to a sanitized DTO — encryptedConfig never leaves the service
return { id, name, provider, status, baseUrl }; // no encryptedConfig field
```

## Enforcement

- **Oxlint** (`security/*` rules, `no-restricted-syntax`, redaction config) +
  **TS config**.
- **Unit test / QA script** — responses asserted free of sensitive fields; 401/403
  and 422 paths covered (see [22](22-testing-and-coverage.md)).
- **Review checklist** — TLS SAN + upload pipeline confirmed for new surfaces.

- Mechanism: `tools/lint/oxlint/backend.config.mjs` - the security lint rules.

## Related skills

- [05-qa-toolkit](../skills/05-qa-toolkit.md)

## Related context

- Root `CLAUDE.md` — "Security", "File Upload Security", "TLS via mkcert".

## Definition of done

- [ ] No secret in any response or log; credentials encrypted at rest.
- [ ] Input validated/bounded; no raw SQL; strict equality.
- [ ] Uploads run the full security pipeline; throttler + Helmet present.
- [ ] New service added to `install-tls` HOSTS; auth enforced.

## QA and tooling scripts never switch TLS validation off

CodeQL fails CI (`js/disabling-certificate-validation`) for any committed script that assigns
`NODE_TLS_REJECT_UNAUTHORIZED = '0'` or sets `rejectUnauthorized: false`; it blocked the release of the
Threads Board when a QA smoke script did. Trust the local mkcert root instead:
`NODE_EXTRA_CA_CERTS="$(mkcert -CAROOT)/rootCA.pem"`. A QA script also keeps no default password: it reads
credentials from the environment and exits when they are missing. `tools/__tests__/tls-validation-guard.test.mjs`
fails locally before CI does; the only exceptions are the paths named in `tools/security/codeql-accepted.json`.
