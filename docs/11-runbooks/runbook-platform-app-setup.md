# Runbook: set up a platform app so users can connect it

A platform (GitHub, Google Drive, Jira, Slack and the rest of the catalogue) lets a user connect their account only when ClawAI can
sign in to it. Some platforms need an **app** made at the vendor by an administrator, once. Others sign in with no app at all.
This runbook says which is which, what to enter, and how to prove it.

**Honest state.** The sign-in code and the proof kit were built and rehearsed against a fake provider
([ADR-324](../13-adr/adr-324-a-normal-message-can-ask-to-connect-a-platform-and-then-use-it.md)). **No real vendor app has been set
up or tested.** Vendor consoles change their screens and rules often; the vendor steps below are the usual path and must be read
against the vendor's own current documentation the first time. Do not announce a platform to users before it has passed the test in
the last section on the local stack and then once on production by its owner.

Nothing here needs an environment variable or a deploy. Keys are typed on an admin screen, sealed with the credential crypto, and are
never shown again. **Never paste a client secret into a chat, a ticket, a document or a file in the repository.**

## Which platforms need an app

| The platform's server offers                                | What you do                                                                                                                                       | Shown to users              |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Discovery plus dynamic client registration (no app to make) | Nothing. Publish it after the check in the last section.                                                                                          | As soon as it is published  |
| Sign-in that needs an app (client id, usually a secret)     | Make the app at the vendor, type its id and secret in the admin screen (steps 1 to 6).                                                            | Only after the app is saved |
| An API key or token the user pastes                         | Nothing for you. The user pastes their own key on the install page; it is write-only.                                                             | As soon as it is published  |
| No hosted server that accepts an ordinary app               | Nothing can be done. It is not in the catalogue, and the docs must not claim it ([feature page](../02-business-product/platform-connections.md)). | Never                       |

A platform whose app is not set up shows **needs admin setup** to an administrator and is not offered to users at all.

## The callback address

Every app has one redirect (callback) address, and the vendor refuses a sign-in that does not match it exactly: same scheme, host,
path, no trailing slash, no language prefix such as `/en`.

```text
https://<the site's host>/api/v1/plugins/oauth/callback
```

For production that is `https://claw-ai.co/api/v1/plugins/oauth/callback`. The admin screen shows the exact address built from the
site's own host name (`CLAW_HOSTNAME`); copy it from there, never type it. Many vendors refuse a host ending in `.local`, so a real
vendor test cannot run on `claw.local`: use the fake provider there, and the public host for the one real check.

## Steps (any vendor)

1. **Make the app** in the vendor's developer console. Type **Web application** or **confidential client** when it asks.
2. **Paste the callback address** above as the only redirect address.
3. **Choose the permissions (scopes)** the platform entry lists. The admin screen shows them next to the form; ask for those and
   nothing more. Reading scopes and changing scopes are separate on most vendors; the catalogue marks each tool READ, WRITE or
   DESTRUCTIVE and asks the user accordingly.
4. **Copy the client id and the secret** when the console shows them. Most consoles show the secret once.
5. In ClawAI open **Admin > Plugins > OAuth apps**, choose the platform (or the group: one Google app serves Drive, Gmail, Docs, Sheets
   and Calendar; one Atlassian app serves Jira and Confluence), paste the client id and the secret, set how the token endpoint wants
   the secret (in the body, in a Basic header, or none for a public client) and any extra sign-in parameters the vendor needs
   (Google needs `access_type=offline` and `prompt=consent` to give a refresh token). Save. The badge must read **set up**. The secret
   box stays empty after saving; leaving it empty on a later save keeps the old one.
6. Press **Check and publish ready platforms**. It reads each ready platform's tools through the egress guard and publishes only
   those that answer. A platform that lists its tools only after sign-in reads them with the first user's own connection, stored per
   user and never shared.

## Per vendor (usual path, verify each time)

| Vendor                                                                   | Where                                                                                                                                           | Things that usually go wrong                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google (Drive, Gmail, Docs, Sheets, Calendar)                            | Google Cloud console > APIs and services (enable each API) > Google Auth Platform (branding, audience, data access) > Clients > Web application | Each API must be enabled. Sensitive and restricted scopes (Gmail reading, Drive full access) need Google's app verification before the app leaves testing, and Gmail restricted scopes may need a security assessment. While testing, only listed test users can sign in. No refresh token without `access_type=offline` and `prompt=consent`. |
| GitHub                                                                   | Settings > Developer settings > OAuth Apps (or GitHub Apps)                                                                                     | An organisation's own repositories need the organisation to approve the app. GitHub's hosted MCP server accepts an OAuth app's token.                                                                                                                                                                                                          |
| Atlassian (Jira, Confluence)                                             | developer.atlassian.com console > OAuth 2.0 (3LO) app                                                                                           | One app serves both products; every site the user can reach must grant it. The vendor's remote server may offer dynamic registration instead: then no app.                                                                                                                                                                                     |
| Slack                                                                    | api.slack.com/apps > OAuth and permissions > Redirect URLs                                                                                      | A workspace admin may have to approve the app before a member can sign in. Bot and user scopes are different lists.                                                                                                                                                                                                                            |
| Microsoft (Outlook, Teams, OneDrive)                                     | Microsoft Entra admin centre > App registrations > Web redirect URI                                                                             | Choose the account types deliberately; a client secret expires and must be replaced before it does.                                                                                                                                                                                                                                            |
| Notion, Linear, Sentry, Figma and others whose servers publish discovery | Nothing to make when dynamic registration works                                                                                                 | If registration is refused, the platform needs an app like the rows above; the admin screen says which.                                                                                                                                                                                                                                        |

A secret that expires (Microsoft, Google in some setups) is a calendar item for the administrator: the day it lapses every user of
that platform is asked to connect again.

## The test with the fake provider (local stack, any time)

The proof kit ([`apps/claw-plugin-service/src/modules/__tests__/proof-kit`](../../apps/claw-plugin-service/src/modules/__tests__/proof-kit))
is test code: a fake provider (metadata, dynamic registration, confidential and public clients, PKCE, rotation, revoke, denied) and a
fake hosted MCP server (list, read, change, delete, sign-in only tools, a tool whose text tries a prompt injection). It sits behind the
egress manager's resolver and transport arguments, so the real guard that refuses private addresses runs in every test. **There is no
setting, header or variable that opens that guard**, and none must ever be added; to try a fake by hand, run the specs.

```text
npm test -w claw-plugin-service -- src/modules/__tests__
npm test -w claw-chat-service -- plugin-surfaces.parity
```

The headless browser specs (`apps/claw-frontend/tests/e2e/plugin-connect-and-consent-cards.spec.ts`,
`plugin-connections-page.spec.ts`) mock the API and answer the sign-in tab themselves; run them against the local stack only.

## The test with a real app (once, by the owner)

1. As a normal user open **Plugins > Connections**, press **Connect** on the platform. A new tab opens on the vendor's own sign-in.
   Accept. The tab closes or shows the landing page; the card reads **Connected** with the account name.
2. In a chat write a plain message with no @ (for example "what is on my calendar tomorrow"). Expect the **read** card first, then
   the answer with the real data.
3. Ask for a change ("add an event tomorrow at ten"). Expect the **change** card with the arguments. Choose **Allow once**. Check at
   the vendor that exactly one thing was made.
4. Ask for a delete. Expect the card every time, whatever was granted.
5. On the connections page press **Disconnect**. Ask again: the platform is offered again as "not connected". At the vendor, check the
   app no longer holds a grant when the vendor publishes revocation.
6. Look in the admin audit log and the service logs: **no secret, code, token or message text** may appear.

## When it breaks

| Symptom                                                      | Likely cause and fix                                                                                                                              |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| The vendor says "redirect URI mismatch"                      | The address in the console is not exactly the one on the admin screen. Copy it again.                                                             |
| Signed in, then asked to connect again after an hour         | The vendor gave no refresh token. Add the extra parameters (Google: `access_type=offline`, `prompt=consent`) and reconnect.                       |
| "Needs admin setup" for everyone after a secret was replaced | The saved secret no longer matches. Type the new one on the OAuth apps screen.                                                                    |
| The sign-in tab never closes                                 | Read the landing page text; it names the reason (denied, expired, failed). Expired means more than ten minutes passed.                            |
| Metadata or token address refused                            | The vendor's discovery named a private or non-https address, or an issuer that does not match. This is the guard working; do not work around it.  |
| The platform is offered but its tools are missing            | It lists tools only after sign-in and nobody has connected yet, or the probe failed. Connect once, then **Refresh** in the admin curation screen. |

Related: [go-live runbook](runbook-platform-connections-go-live.md) (deploy, enter the apps, publish, prove, turn off),
[runbook-plugin-admin](runbook-plugin-admin.md) (curation, approval queue, rules, audit),
[service guide: plugin](../04-backend/service-guide-plugin.md), [skill: connect a platform in chat](../../skills/connect-a-platform-in-chat.md).
