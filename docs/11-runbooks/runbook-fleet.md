# Runbook — Fleet Admin + SSO (Stream 40)

Backend at `apps/claw-agent-service/src/modules/fleet/`. Routes:

- `POST /agent/organizations` — create org (caller becomes OWNER)
- `GET /agent/organizations` — list orgs the user is a member of
- `GET /agent/organizations/:id/members` — list members
- `POST /agent/organizations/:id/members` — add member with role
- `POST /agent/organizations/:slug/sso/metadata` — save the IdP issuer and certificate fingerprints (OWNER/ADMIN)
- `POST /agent/organizations/:slug/sso/callback` — SAML POST-binding callback (public)

## Fleet RBAC + capability scoping

`AccessPolicy.orgId` lets policies be scoped to a specific organization. The capability risk service queries `findActiveForCapabilityClass(class, orgIds)` — a user sees:

- Global policies (`orgId = null`) — system defaults
- Policies scoped to any org they're a member of

A policy with `orgId` set is invisible to non-members. This is the fleet RBAC enforcement point.

## SAML SSO

The verifier (`utilities/saml-verifier.utility.ts`, no SAML library) accepts a response only when the organization saved
the SHA-256 fingerprint of the signing certificate, the response carries **that X509 certificate** (a bare public key is
refused, and the key a response carries proves nothing by itself), the certificate signed `SignedInfo` (RSA-SHA256) and
the digest covers the one assertion the NameID and attributes are read from.

**It is not ready for a production identity provider:** there is no XML canonicalization, no real IdP is verified, and
expiry, audience, recipient, `InResponseTo` and replay are not checked. Nothing creates a user or a session from the
callback. Checks and reason codes:
[service guide](../04-backend/service-guide-agent.md#saml-sign-in-verification-2026-11-29).

### Configuring SSO for an org

```bash
# The issuer is the exact <saml:Issuer> string. The fingerprint is of the active signing certificate:
#   openssl x509 -in idp-signing-cert.pem -noout -fingerprint -sha256
curl -X POST $API/api/v1/agent/organizations/<slug>/sso/metadata \
  -H "authorization: Bearer $JWT" \
  -H 'content-type: application/json' \
  -d '{"expectedIssuer":"<issuer>","acceptedFingerprintsSha256":["AB:CD:..."]}'
```

With no fingerprint saved, every sign-in is refused.

### Receiving callbacks

```
https://<your-claw-host>/api/v1/agent/organizations/<slug>/sso/callback
```

The body needs both of these. An IdP's own HTTP-POST form sends no `organizationSlug`, so an IdP cannot post here
directly today.

- `organizationSlug` — must equal the slug in the path
- `SAMLResponse` — base64-encoded SAML response

## Mock IdP for testing

`qa/saml-mock-idp.mjs` (local only: `qa/*` is gitignored) makes a throwaway key and certificate and signs a response:

```bash
node qa/saml-mock-idp.mjs --user qa@example.test --org my-org
# Outputs JSON: { expectedIssuer, ssoMetadata, samlResponseBase64, metadata }
# Save `ssoMetadata` on the organization first.
```

## Common operational issues

### "SAML_VERIFICATION_FAILED"

The reason is only in the log line `handleCallback: SAML verification failed slug=<slug> reason=<reason>`. The table of
reasons is in the [production tenant runbook](runbook-saml-sso-production-tenant.md#6-troubleshooting). Never fix
`certificate_not_trusted` by copying the fingerprint out of the failing response.

### "SSO_DISABLED" and "SSO_NOT_CONFIGURED"

No metadata is saved for the organization. POST to `/sso/metadata` first.

### "SAML_SLUG_MISMATCH"

The `slug` in the URL path differs from `body.organizationSlug`. The request must carry both.

### "User authenticated but no membership"

The callback returns `nameId` and creates no user, membership or session. Session creation is not built, and must not be until the unchecked conditions above are checked.

## Health checks

```bash
docker exec claw-pg-agent psql -U claw -d claw_agent -c \
  "SELECT name, slug, \"ssoEnabled\", \"createdAt\" FROM organizations;"

docker exec claw-pg-agent psql -U claw -d claw_agent -c \
  "SELECT \"organizationId\", role, COUNT(*) FROM organization_members GROUP BY 1, 2;"
```

## Related documents

- [Capability Framework Runbook](runbook-capability-framework.md)
