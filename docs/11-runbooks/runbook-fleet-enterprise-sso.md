# Runbook — Fleet Enterprise SSO + Device Governance

> Owner: Desktop Agent V2 Stream 07
> Added: 2026-05-24

ClawAgent's fleet layer (`apps/claw-agent-service/src/modules/fleet/`)
ships a SAML 2.0 response check and a mock IdP harness.

> **Not ready for a production identity provider (2026-11-29).** The check does no XML canonicalization and has not
> been verified against Okta, Microsoft Entra or Auth0. It does not check `NotOnOrAfter`, audience, recipient,
> `InResponseTo` or replay. The callback creates no user and no session, and nothing may build one on it until those
> are done. Full list of checks and reason codes:
> [service guide, SAML sign-in verification](../04-backend/service-guide-agent.md#saml-sign-in-verification-2026-11-29).

## SAML verifier: what exists

| Component                                         | Status                                                                                  |
| ------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `utilities/saml-verifier.utility.ts`              | RSA-SHA256 via `node:crypto`: pinned certificate, signature and assertion digest        |
| `services/saml.service.ts` + `saml.controller.ts` | `/organizations/:slug/sso/metadata` + `/sso/callback` endpoints                         |
| `qa/saml-mock-idp.mjs`                            | Makes a key and certificate, signs a response, prints the metadata to save (not posted) |
| Org-scoped SSO toggle (`Organization.ssoEnabled`) | Set by saving metadata                                                                  |
| Org-scoped IdP settings (`ssoMetadataJson`)       | JSON: `expectedIssuer` + `acceptedFingerprintsSha256`. No metadata XML is read          |
| Just-in-time user provisioning and role mapping   | **Not built.** The callback returns `nameId`, `orgId` and `attributes` only             |

## Registering an identity provider

### Step 1: get two values from the IdP

The exact `<saml:Issuer>` string, and the SHA-256 fingerprint of the **active signing** certificate:

```bash
openssl x509 -in idp-signing-cert.pem -noout -fingerprint -sha256
```

### Step 2: save them

```bash
# As an OWNER or ADMIN of the organization. Colons and capitals are accepted.
curl -X POST \
  -H "Authorization: Bearer <JWT>" \
  -H "Content-Type: application/json" \
  -d '{"expectedIssuer":"<issuer>","acceptedFingerprintsSha256":["AB:CD:..."]}' \
  https://<your-claw-host>/api/v1/agent/organizations/<org-slug>/sso/metadata
```

204 on success. **With no fingerprint saved every sign-in is refused.** Organizations configured before 2026-11-29
without one must run this again. The list holds up to 10, so save the old and the new one during a certificate rotation.
Whoever can call this route decides which certificate is trusted.

### Step 3: assertion consumer service URL

```
https://<your-claw-host>/api/v1/agent/organizations/<org-slug>/sso/callback
```

The route requires `organizationSlug` in the body beside `SAMLResponse`, which an IdP's HTTP-POST form does not send, so an IdP cannot
post to it directly today.

### Step 4: read the result

200 returns `{ nameId, orgId, attributes }`. A refusal is 401 `SAML_VERIFICATION_FAILED`; the reason is only in the
log line `handleCallback: SAML verification failed slug=<slug> reason=<reason>`.

## Device governance

The desktop agent fleet is governed via:

1. **Per-org default policies** seeded at org-create time
   (`PolicyRepository.findActiveForCapabilityClass(class, orgIds)`).
   Org-scoped policies override the global default; the highest
   `priority` field wins. There is no HTTP route that creates or edits an
   `AccessPolicy`; rows come from the startup seeds or the database.
2. **Device matrix** — `GET /agent/organizations/:id/devices` (V2
   Stream 07) lists every Device row whose owner is a member of the
   org. Includes `lastSeenAt`, `status`, `agentVersion`, paired-OS, and
   the count of PENDING capability invocations. Useful for triaging
   stale or revoked devices.
3. **Mass-revoke** — operators with OrganizationRole=OWNER can call
   `POST /agent/devices/:id/revoke` against every device in the org.
   A future Stream 07.x will add a single mass-revoke endpoint that
   takes an org id + a reason string.
4. **Agent CLI version pinning** — set `Organization.minimumAgentVersion`
   to refuse heartbeats from out-of-date CLIs (forces auto-update).
   Not yet wired; tracked in `docs/14-risk-debt/technical-debt.md`.

## Rollback procedure

If the SSO callback has to be turned off:

1. **Disable SSO** for the affected organization:
   ```sql
   UPDATE organizations SET "ssoEnabled" = false WHERE id = '<orgId>';
   ```
   The callback then answers 403 `SSO_DISABLED`. Email and password sign-in does not depend on it.
2. Keep `ssoMetadataJson` for debugging.
3. Collect the `SamlService` log line with its `reason=`. Never paste a whole SAML response into a ticket: it holds
   personal data.

Do not fix a refusal by weakening a check.

## See also

- `apps/claw-agent-service/src/modules/fleet/utilities/saml-verifier.utility.ts`
- `qa/saml-mock-idp.mjs` — local IdP harness; re-runnable
- `plan-prompts/ClawAI_desktop_agent_v2_flagship_pack/07_fleet_enterprise_sso_and_device_governance.md`
