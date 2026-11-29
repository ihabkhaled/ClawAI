# Runbook — Wire a production SAML IdP into ClawAI Fleet SSO

**Audience:** Fleet/Org administrators bringing their tenant onto ClawAI
**Service:** `claw-agent-service` Stream 40 — `FleetModule` + `SamlController`
**Status (2026-11-29):** NOT ready for a production tenant. Only responses from the mock IdP are verified. Read the
box below before configuring anything.

> The verifier does **no XML canonicalization**: it accepts a response only when the IdP sends `SignedInfo` and the
> assertion byte for byte in the form it signed. **Okta, Entra, Auth0, Keycloak and Google Workspace are unverified.**
> It does not check `NotOnOrAfter`, audience, recipient, `InResponseTo` or replay, and the callback requires `organizationSlug` beside `SAMLResponse`, which
> an IdP's form POST does not send. Nothing creates a session from it, and nothing may until these are fixed. The IdP-side steps
> in section 2 are kept for that work.

---

## 0. What lives where (so you know what you're configuring)

- Verifier code: [apps/claw-agent-service/src/modules/fleet/utilities/saml-verifier.utility.ts](../../apps/claw-agent-service/src/modules/fleet/utilities/saml-verifier.utility.ts)
- Service: [apps/claw-agent-service/src/modules/fleet/services/saml.service.ts](../../apps/claw-agent-service/src/modules/fleet/services/saml.service.ts)
- Controller: [apps/claw-agent-service/src/modules/fleet/controllers/saml.controller.ts](../../apps/claw-agent-service/src/modules/fleet/controllers/saml.controller.ts)
- Mock IdP harness: `qa/saml-mock-idp.mjs` — a local, gitignored script (`qa/*` is not committed), so it exists only on a machine that has it.

The verifier is library-free: a strict forward-only XML reader (`saml-strict-xml.utility.ts`), the wrapping checks in
`saml-signed-assertion.utility.ts` and Node `crypto`. It refuses, with 401, unless the organization saved the
certificate's SHA-256 fingerprint, that certificate signed `SignedInfo` (RSA-SHA256) and the digest covers the one
assertion the NameID and attributes are read from. All reasons:
[service guide](../04-backend/service-guide-agent.md#saml-sign-in-verification-2026-11-29).

## 1. Prerequisites

- Admin access to your IdP tenant (Okta / Entra / Auth0).
- A ClawAI JWT of an OWNER or ADMIN of that organization (a platform admin who is not a member gets 404).
- An ACS URL: `https://<your-claw-host>/api/v1/agent/organizations/<org-slug>/sso/callback`.
- An entityId for ClawAI: `claw-fleet-<org-slug>` (free-form; must match what the IdP sends back).

## 2. IdP-side configuration

### 2a. Okta

1. Apps → **Create App Integration** → **SAML 2.0**.
2. **General**: app name `ClawAI Fleet — <org>`.
3. **SAML Settings**:
   - **Single sign on URL**: `https://<your-claw-host>/api/v1/agent/organizations/<slug>/sso/callback`
   - **Audience URI (SP Entity ID)**: `claw-fleet-<slug>`
   - **Name ID format**: `EmailAddress`
   - **Application username**: `Email`
   - **Attribute Statements**:
     | Name    | Name format | Value                                          |
     | ------- | ----------- | ---------------------------------------------- |
     | `email` | Basic       | `user.email`                                   |
     | `role`  | Basic       | `appuser.role` (or hardcode `MEMBER` to start) |
4. **Feedback** → **Finish**.
5. From the app's **Sign On** tab, click **View Setup Instructions** and grab:
   - **Identity Provider Issuer** (your `expectedIssuer`)
   - **X.509 Certificate** (download the .pem; you'll need its SHA-256 fingerprint)

### 2b. Microsoft Entra ID

1. **Enterprise applications** → **New application** → **Create your own** → name `ClawAI Fleet — <org>`.
2. **Single sign-on** → **SAML**.
3. **Basic SAML Configuration**:
   - **Identifier (Entity ID)**: `claw-fleet-<slug>`
   - **Reply URL (ACS)**: `https://<your-claw-host>/api/v1/agent/organizations/<slug>/sso/callback`
4. **Attributes & Claims** — add `email` (`user.mail`) and `role` (constant or group claim).
5. Download the **Certificate (Base64)** and copy the **Login URL** + **Microsoft Entra Identifier**. The Identifier is your `expectedIssuer`.

### 2c. Auth0

1. **Applications** → **Create Application** → **Regular Web Application**.
2. **Settings** → **Advanced Settings** → **Endpoints** — note the **SAML Protocol URL** (the IdP-side login URL).
3. **Connections** → enable an **Enterprise → SAMLP Identity Provider** wrap if Auth0 is fronting another IdP.
4. **Addons** → enable **SAML 2.0** on the application:
   - **Application Callback URL**: `https://<your-claw-host>/api/v1/agent/organizations/<slug>/sso/callback`
   - **Entity ID**: `claw-fleet-<slug>`
   - In the JSON **Settings** field, add:
     ```json
     {
       "mappings": { "email": "email", "role": "https://your.app/role" },
       "signResponse": true,
       "signatureAlgorithm": "rsa-sha256",
       "digestAlgorithm": "sha256"
     }
     ```
5. **Download the metadata.xml** — it contains the certificate + issuer.

## 3. Compute the SHA-256 fingerprint of the IdP cert

```bash
# from the X.509 PEM the IdP gave you
openssl x509 -in idp-cert.pem -noout -fingerprint -sha256 \
  | tr -d ':' | awk -F= '{print tolower($2)}'
```

The output is a 64-char hex string. Save as `IDP_CERT_SHA256`. The route also accepts the colon and capital spelling
`openssl` prints. Without a saved fingerprint every sign-in is refused.

## 4. ClawAI-side wiring

For each org you want to enable SSO on:

```bash
# 1. Get an admin JWT
TOKEN=$(curl -fsS -X POST $CLAW/api/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"admin@your.org","password":"..."}' \
  | jq -r '.tokens.accessToken')

# 2. Create the org (or use an existing slug)
curl -fsS -X POST $CLAW/api/v1/agent/organizations \
  -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d '{"slug":"acme","name":"Acme Corp"}'

# 3. Register the IdP metadata on the org
curl -fsS -X POST $CLAW/api/v1/agent/organizations/acme/sso/metadata \
  -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d "{
    \"expectedIssuer\": \"$IDP_ISSUER\",
    \"acceptedFingerprintsSha256\": [\"$IDP_CERT_SHA256\"]
  }"
# Expected: HTTP 204 No Content
```

`expectedIssuer` is the literal `<saml:Issuer>` string from the IdP's responses (e.g. `http://www.okta.com/exk1abc2def3GHi4jK5l`).

## 5. Verify

1. Send a response as JSON `{"organizationSlug":"<slug>","SAMLResponse":"<base64>"}` to the callback.
2. Success is 200 `{ nameId, orgId, attributes }`. It creates no user and no session.
3. A refusal is logged as `handleCallback: SAML verification failed slug=<slug> reason=<reason>`.

## 6. Troubleshooting

Every verification failure is HTTP 401 with code `SAML_VERIFICATION_FAILED`; read `reason=` in the log.

| `reason=`                           | Meaning and fix                                                                                                                                                |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `issuer_mismatch`                   | `expectedIssuer` is not the `<saml:Issuer>` of both the response and the assertion; copy it verbatim                                                           |
| `no_trusted_certificate_configured` | No fingerprint is saved: run section 3 and section 4 step 3                                                                                                    |
| `certificate_not_trusted`           | The response is signed with another certificate. Check the IdP's **active signing** certificate yourself. Never copy the fingerprint out of a failing response |
| `certificate_invalid`               | `X509Certificate` is not a certificate (a bare public key is refused), or its key is not RSA                                                                   |
| `signature_invalid`                 | `SignedInfo` was not signed by that key, or arrived in another form than it was signed in                                                                      |
| `assertion_digest_mismatch`         | The assertion changed after signing, or it needs canonicalization, which this verifier does not do                                                             |
| `unsupported_response:<what>`       | A shape the verifier refuses: comments, two assertions or signatures, a signature on the `Response`, SHA-1                                                     |

HTTP 403 `SSO_DISABLED`: no metadata is saved. HTTP 400 `SAML_SLUG_MISMATCH`: the body and path slugs differ. HTTP 429:
the callback allows 30 requests a minute per address.

## 7. Cert rotation

`acceptedFingerprintsSha256` holds up to 10 fingerprints. For a rotation with no gap, `POST /sso/metadata` with both the
old and the new one, switch the IdP, then post again with only the new one. Each post replaces the whole setting.

## 8. Testing without an IdP tenant

`qa/saml-mock-idp.mjs` makes a throwaway key and self-signed certificate and signs a response:

```bash
# 1. Get a JWT and create the organization (section 4, steps 1 and 2)

# 2. Generate a mock IdP response
IDP=$(node qa/saml-mock-idp.mjs --user qa@org.test --org qa-org)

# 3. Save its issuer and certificate fingerprint
curl -fsS -X POST $CLAW/api/v1/agent/organizations/qa-org/sso/metadata \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d "$(echo "$IDP" | jq -c .ssoMetadata)"

# 4. Fire the callback
SAML=$(echo "$IDP" | jq -r .samlResponseBase64)
curl -fsS -X POST $CLAW/api/v1/agent/organizations/qa-org/sso/callback \
  -H 'content-type: application/json' \
  -d "{\"organizationSlug\":\"qa-org\",\"SAMLResponse\":\"$SAML\"}"
# 200 { nameId, orgId, attributes: [...] }
```

Each run makes a new key, so step 3 has to be repeated with each new response.
