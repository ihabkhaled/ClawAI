# Runbook: take platform connections live, step by step

When to use it: the platform-connections work (connect GitHub, Google, Slack and the rest from a normal chat message) is merged to
`main` and you are about to let people use it. It covers the deploy, the settings, the vendor apps, the test per vendor and the
way back. It sits on top of [runbook-platform-app-setup](runbook-platform-app-setup.md) (what an app is and the per-vendor
console steps) and [runbook-plugin-admin](runbook-plugin-admin.md) (curation, audit).

**Honest state.** GitHub, Atlassian, draw.io, ImageKit developer tools, Squarespace and Structurizr were proven in
chat on claw-ai.co (section 10); no other vendor has been. The deploy facts were read from
`scripts/deploy-prod.sh`, `scripts/docker-entrypoint.prod.sh`, `scripts/prod-required-env.manifest` and the code on the branch.
Vendor screens change: read each vendor's own current page the first time. The public marketing page ships dark
(`PLATFORM_CONNECTIONS_PUBLIC_PAGE_LAUNCHED = false`, [launch gate test](../../apps/claw-frontend/src/app/__tests__/platform-connections-launch-gate.test.ts)):
flipping it is a separate code change after every vendor below has passed.

## 1. Order of work

1. Push to `main`. A push to `main` deploys production (owner order 2026-12-04), so do steps 2 and 3 first.
2. Check the production `.env` (section 2). Nothing new is needed, but check it before the script does.
3. Know what the deploy will do (section 3). Take a look at the plan: `./scripts/deploy-prod.sh --plan --changed-files <file>` on the server.
4. Watch the deploy. It builds, backs up, recreates, reloads nginx and waits for health (section 3).
5. Enter the OAuth apps and publish the platforms (section 5). Until then every platform that needs an app shows "needs admin setup"
   to admins and is not offered to users.
6. Smoke test each vendor (section 7), one at a time. Publish only the vendors that pass.
7. Only then think about the marketing page and telling users.

## 2. Environment variables, by name

**No new variable is added by this work.** Checked by listing the staged changes under `docker/`, `scripts/` and the services'
`app/config`: none. Values are never printed here or anywhere.

| Name                                        | Service                                                                    | State                                         | Where it is checked                                                                                                                                                        |
| ------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PLUGIN_ENCRYPTION_KEY`                     | plugin-service                                                             | exists; **seals every OAuth secret**          | `scripts/prod-required-env.manifest` (hex64) before the deploy; service start (`apps/claw-plugin-service/src/app/config/app.config.ts`, refuses a weak or all-zero key)    |
| `PG_PLUGIN_PASSWORD`, `PLUGIN_DATABASE_URL` | plugin-service                                                             | exists                                        | manifest; service start                                                                                                                                                    |
| `CLAW_HOSTNAME`                             | plugin-service (and nginx, installers)                                     | exists; **sets the callback address**         | `app.config.ts` defaults it to `claw.local`: a production `.env` that lacks it would show a `claw.local` callback to vendors. Check it reads the public host before step 5 |
| `INTER_SERVICE_AUTH_TOKEN`, `JWT_SECRET`    | plugin-service, chat-service, all                                          | exists                                        | service start (32 characters at least)                                                                                                                                     |
| `AUTH_SERVICE_URL`, `FILE_SERVICE_URL`      | plugin-service                                                             | exists                                        | service start                                                                                                                                                              |
| `PLUGIN_SERVICE_URL`                        | chat-service, health-service                                               | exists; default `https://plugin-service:4021` | chat-service `app.config.ts`; manifest line for health-service                                                                                                             |
| `CLAW_ADMIN_EMAIL`, `CLAW_ADMIN_PASSWORD`   | the operator's shell only, for `scripts/ops/enter-platform-oauth-apps.mjs` | never stored on the server                    | read by the script from its own shell                                                                                                                                      |

Vendor client ids and secrets are **not** environment variables. They are typed on the admin screen (or entered by the script in
section 5), sealed with `PLUGIN_ENCRYPTION_KEY` and stored in `plugin_oauth_apps`. Consequence: **never rotate
`PLUGIN_ENCRYPTION_KEY` without re-entering every app**: a secret that no longer opens reads as "needs admin setup" (logged as
`the stored secret of app <name> does not open`).

The plugin-service certificate must be a SAN of `certs/claw.crt` (manifest rule `cert-san`); it already is in production.

## 3. What the deploy does (read from `scripts/deploy-prod.sh`)

1. Takes the lock, refuses a dirty tracked tree, checks out the exact commit, then **checks the required `.env`** and the database
   container (`claw-pg-plugin` must be healthy; the script never starts databases).
2. Works out the services to rebuild from the diff. This change touches **plugin-service, chat-service, the frontend** and, through
   the shared packages, their consumers, plus **nginx** (new callback location, see below). The `--plan` command prints the exact list.
3. Builds the images. A failed build recreates nothing.
4. **Pre-release backup.** Three new `migration.sql` files are in the release, so the script takes a backup after the build and
   before any container moves, and **aborts the deploy if it fails** (a missing `/etc/claw-backup` only warns). See
   [runbook-backups](runbook-backups.md). `CLAW_DEPLOY_SKIP_BACKUP=1` is the emergency way past a broken tool, not for this release.
5. Recreates services. The plugin-service entrypoint (`scripts/docker-entrypoint.prod.sh`) runs `prisma migrate deploy` first
   (retries 10 times, 3 seconds apart), then starts Node. So **migrations run at container start, forward only**.
6. Reloads nginx (`reload_nginx`); if the bind mounts are stale it recreates nginx. The new config adds
   `location ^~ /api/v1/plugins/oauth/callback` with its own access log format `claw_plugin_oauth`: the log line has a fixed path with
   no query and no referer, because the query holds a one-time code. Check after the deploy that the callback still answers
   (section 6).
7. Waits for every recreated service to be healthy (default 420 seconds each; plugin-service probes `https://localhost:4021/api/v1/health`),
   records the SHA only then, takes a post-release backup (a failure only warns) and prunes Docker disk.
8. **A failed deploy rolls the images back** to the previous ones. It never reverses a migration.

Order that matters when you split by hand: plugin-service (and its migration) before chat-service and the frontend, because chat-service
calls the new plugin-service routes. The script's own order is the compose order; if chat-service is up first for a minute, a message
that needs a platform just does not offer one.

## 4. Migrations and their way back

All three are in `apps/claw-plugin-service/prisma/migrations/` and are **additive** (read from the files):

| Migration                                            | What it adds                                                                                                                                                                                                                             |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261223150000_platform_connections`                | 3 enums; 2 nullable columns on `plugin_oauth_states`; tables `plugin_oauth_apps`, `plugin_oauth_app_slugs`, `plugin_oauth_discoveries`, `plugin_install_tools`, `plugin_tool_permissions`, `plugin_connect_requests` (and their indexes) |
| `20261223160000_run_ledger`                          | enum `RunClaimState`; table `plugin_run_claims`                                                                                                                                                                                          |
| `20261223170000_plugin_tool_permission_granted_risk` | nullable column `granted_risk` on `plugin_tool_permissions`                                                                                                                                                                              |

**Going back to the previous image needs no SQL.** The old Prisma client reads only the tables and columns it knows; new tables,
enum types and nullable columns are invisible to it. This is read from the migration files, not run: prove it on a throwaway
database before relying on it (restore tests use mock data only, never prod).

If you also want the schema gone (rarely worth it), a person runs this in `claw_plugin` **after the old image is up and after a backup**.
It deletes every saved OAuth app, tool permission and connect request, so every platform shows "needs admin setup" again. The deploy
script never runs it. Drop the columns and tables, then the enums, then forget the three migrations so the next release re-applies them:

```sql
-- docker exec -it claw-pg-plugin psql -U claw -d claw_plugin   (names from docker/docker-compose.prod.databases.yml: check them first)
ALTER TABLE "plugin_tool_permissions" DROP COLUMN IF EXISTS "granted_risk";
DROP TABLE IF EXISTS "plugin_run_claims", "plugin_connect_requests", "plugin_tool_permissions", "plugin_install_tools",
  "plugin_oauth_discoveries", "plugin_oauth_app_slugs", "plugin_oauth_apps";
ALTER TABLE "plugin_oauth_states" DROP COLUMN IF EXISTS "connect_request_id", DROP COLUMN IF EXISTS "issuer";
DROP TYPE IF EXISTS "RunClaimState", "ConnectRequestStatus", "ToolPermissionValue", "OAuthTokenAuthMethod";
DELETE FROM "_prisma_migrations" WHERE "migration_name" IN
  ('20261223150000_platform_connections','20261223160000_run_ledger','20261223170000_plugin_tool_permission_granted_risk');
```

(The SQL is a plan, NOT RUN. A foreign key from `plugin_tool_permissions` to the installs table is dropped with it; check with `\d` first.)
Going back with this schema left in place is the normal path: `CLAW_DEPLOY_ALLOW_ROLLBACK=1 ./scripts/deploy-prod.sh <older sha>`.

## 5. Enter each OAuth app and publish

Which platforms need an app (read from the seeds in `apps/claw-plugin-service/src/modules/admin-curation/constants/platform-seeds/`):

| Needs an app you make                                                                                                                                                           | Needs no app                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Google (Drive, Gmail, Docs, Sheets, Slides, Calendar, Chat, Contacts, Tasks: **one** app), Microsoft 365 and Fabric IQ (one app), GitHub, Slack, HubSpot, Figma, Dropbox, Asana | Atlassian, Notion, Linear, Sentry and about 100 more (discovery plus dynamic registration) |

**The callback address** is the same for every vendor: `https://<CLAW_HOSTNAME>/api/v1/plugins/oauth/callback`, so in production
`https://claw-ai.co/api/v1/plugins/oauth/callback`. No trailing slash, no `/en`. Copy it from Admin > Plugins > OAuth apps.

| Vendor                                    | Where the console asks for it (usual name, verify)                          | Notes                                                                                                                                     |
| ----------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Google                                    | Google Auth Platform > Clients > Web application > Authorized redirect URIs | Enable each API first. Needs `access_type=offline` and `prompt=consent` (the script sets them). Sensitive scopes need Google verification |
| Microsoft                                 | Entra > App registrations > Authentication > Web > Redirect URI             | No secret is entered for these two entries (`secret: none`); the secret of an Entra app, if any, expires: keep a date                     |
| Slack                                     | api.slack.com/apps > OAuth and Permissions > Redirect URLs                  | Secret required. A workspace admin may have to approve                                                                                    |
| GitHub                                    | Settings > Developer settings > OAuth Apps > Authorization callback URL     | Secret required. The field takes one address, and any path below it is accepted: `https://claw-ai.co/` also covers the site's own sign-in |
| HubSpot                                   | the custom MCP connector's auth settings > Redirect URL                     | Secret optional                                                                                                                           |
| Figma                                     | the app's OAuth settings > Callback URL                                     | No secret; Figma must approve the client first                                                                                            |
| Dropbox                                   | App console > OAuth 2 > Redirect URIs                                       | Secret optional                                                                                                                           |
| Asana                                     | Developer console > app > OAuth > Redirect URL                              | Secret required                                                                                                                           |
| Atlassian, Notion, Linear, Sentry, others | nothing to enter: the callback is sent when ClawAI registers itself         | If registration is refused the admin screen says so and the platform needs an app                                                         |

**Entering the apps.** Either type each on Admin > Plugins > OAuth apps, or use the script. It signs in as an administrator, shows
what it would do, and writes only with `--apply`. It prints names and a status word, never a client id, secret, password or token.

```bash
# in your own shell, on a trusted machine. The file stays outside the repository.
export CLAW_ADMIN_EMAIL=...        # an account with the plugins admin permission
export CLAW_ADMIN_PASSWORD=...
node scripts/ops/enter-platform-oauth-apps.mjs --file ~/platform-apps.json --base https://claw-ai.co            # dry run
node scripts/ops/enter-platform-oauth-apps.mjs --file ~/platform-apps.json --base https://claw-ai.co --apply    # write
```

The file: `{ "apps": { "google": { "clientId": "...", "clientSecret": "..." }, "slack": { ... } } }`, or a dotenv file with
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` style lines. Known names (`google`, `microsoft`, `slack`, `hubspot`, `figma`,
`dropbox`, `asana`) already carry their platform list and sign-in parameters. `--only google,slack` limits a run. Exit code 0 is
all good, 1 a failure, 2 refused to start. Leaving the secret out for an app that is already saved keeps the stored one.
The script fills Slack's two sign-in addresses itself, and a run never clears addresses saved earlier. The HubSpot, Figma,
Dropbox and Asana entries name none; whether the vendor's discovery supplies them is **unknown until the first real sign-in**; if it fails, add `authorizeUrl` and `tokenUrl` to that app's entry.

**Publish.** Admin > Plugins > Catalog curation > **Check and publish ready platforms** (or
`POST /api/v1/plugins/admin/curated/publish-ready`; run again while `remaining` is above 0). It publishes only the platforms whose
tool list answers. A platform that lists tools only after sign-in is published on the first user's own connection.

**Prove a few first.** The same call with `{"slugs": ["github", "gmail"]}` publishes only the named platforms, so users are not
offered one nobody has signed in to yet. Publish the next ones when their row in section 7 passed; add `"dryRun": true` to look first.

A row with reason `SIGN_IN_UNAVAILABLE` answers, but its sign-in data breaks one of our rules, so Connect would always fail. On
2026-12-24 nine platforms were in this state because an endpoint sits on another origin than the issuer: PlanetScale, Turso, Close,
Apify, Whimsical, Descript, incident.io, Read AI and Teamwork. That rule is deliberate; do not loosen it for one vendor without a security review.

**Check the apps were saved:** `GET /api/v1/plugins/admin/oauth-apps` shows `hasSecret` per app; the audit log
(`GET /api/v1/plugins/admin/audit?limit=50`) shows `OAUTH_APP_SAVED` with the name and slugs, no values.

## 6. Check the callback and logs right after the deploy

1. Open `https://claw-ai.co/api/v1/plugins/oauth/callback` with no query. What the page says was **not checked here**; what matters is that it is answered by plugin-service and is not a 502 or an nginx error page. If it is a 502, nginx did not take the new config: `docker exec <nginx> nginx -t`.
2. `docker logs claw-plugin-service --since 10m`: look for `start:`, `connect:`, `complete:` lines. Warnings you may meet:
   `callback from a different issuer`, `callback from a browser that did not start the sign-in`, `the stored secret of app <name>
does not open`, `refresh: ... <kind>`, `revokeAtProvider: ... not revoked`, `notify: the connect request ... was not told`.
   Lines carry an owner kind and id and short codes, never a token, code or message text. If you ever see one, stop and treat it as an incident.
3. Chat side: `docker logs` of the chat-service containers (several replicas run in production; list them with
   `docker ps --filter name=chat-service`) and look at `PluginToolLoopManager` and `PlatformConnectManager` warnings.
4. Edge: the callback's access line in nginx's access log has the fixed path and no query (`claw_plugin_oauth` format).
5. Health: `claw-plugin-service` healthy in `docker ps`; the deploy status page shows the SHA.
6. **Metrics.** I found no Prometheus metric or dashboard that is specific to platform connections or the plugin service
   (searched `infra/prometheus` and both services' sources). Use the container health, the logs above and these tables instead; a
   real metric is a separate change:
   - connections: `plugin_installs`; sign-in tries: `plugin_oauth_states`; asks to connect: `plugin_connect_requests`
     (status `PENDING`, `CONNECTED`, `DECLINED`, `EXPIRED`); calls: `plugin_invocations`; changes claimed once: `plugin_run_claims`.

## 7. Smoke test per vendor (one read, one change)

Use a throwaway account at the vendor and a test workspace, repo, calendar or sheet. As a normal ClawAI user: **Plugins >
Connections > Connect**, accept at the vendor, see **Connected**. Then in a chat, with no @:

| Vendor                  | Read (expect the read card, then real data)          | Change (expect the change card, **Allow once**, then check exactly one thing exists at the vendor)                                               |
| ----------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Google Drive            | "list my 5 newest files"                             | "make a folder called claw smoke test"                                                                                                           |
| Gmail                   | "show the subject of my last email"                  | "make a draft to myself that says test" (a draft, not a send)                                                                                    |
| Google Calendar         | "what is on my calendar tomorrow"                    | "add an event tomorrow at ten called claw smoke test"                                                                                            |
| Google Docs / Sheets    | "read the doc/sheet named smoke test"                | "add the line test to it"                                                                                                                        |
| Microsoft 365           | "what meetings do I have today"                      | its scope is the Ask scope only (read from the seed): look at the tool list; if no tool changes anything, say so and do not invent a change test |
| Slack                   | "find messages about smoke test in the test channel" | "post test in the test channel"                                                                                                                  |
| GitHub                  | "who am I on GitHub"                                 | "open an issue in my test repo called claw smoke test"                                                                                           |
| Atlassian               | "list my Jira projects"                              | "create an issue in the test project"                                                                                                            |
| Notion                  | "search my Notion for smoke test"                    | "add a page called claw smoke test"                                                                                                              |
| Linear                  | "list my open issues"                                | "create an issue called claw smoke test"                                                                                                         |
| Sentry                  | "list my projects"                                   | read-only entry unless the tool list says otherwise: read the card list first                                                                    |
| Figma                   | "describe the selected frame of my test file"        | "add a comment to my test file"                                                                                                                  |
| HubSpot, Dropbox, Asana | "list the 5 newest records, files or tasks"          | "create a note, a folder or a task called claw smoke test"                                                                                       |

After each: ask for a delete, expect the card every time; press **Disconnect**, ask again, expect "not connected"; read the plugin-service log
for the window and the audit log: no secret, code, token or message text. A tool name or phrasing above that the vendor does not offer
means that row is **not** tested: write that down instead of passing it.

Also in a thread with GitHub connected, check that file work steps aside (nothing may go to the document maker): "in <test repo> add a file
src/hello.js that prints hello, commit it to main", then "now edit that file so it prints hello from ClawAI, and commit", then "delete b.txt on
the branch feature-one", and the Arabic of each. Each must show the GitHub approval card. "make a PDF of this" and "write me a PDF about
GitHub" must still make a PDF.

## 8. Switch it off fast (from the mildest to the hardest)

1. **One platform:** Admin > Plugins > Catalog curation toggle, or `PATCH /api/v1/plugins/admin/curated/<slug>/state` with
   `{"enabled": false}`. It leaves the catalogue and its installs read "unavailable". Reversible.
2. **One vendor's sign-in:** delete its app (`DELETE /api/v1/plugins/admin/oauth-apps/<name>`, 204). Its platforms show "needs admin setup" and are not offered.
   Users already connected keep their stored connection until its token fails.
3. **Stop chat offering to connect:** setting `connections.autoSuggest` to false: `PATCH /api/v1/plugins/admin/settings` with
   `{"values": {"connections.autoSuggest": false}}`. A user can still use the connections page.
4. **Stop users' own servers:** `userServers.enabled` false (same call). Not part of this work, but it is the same switch screen.
5. **Everyone off:** remove the `PLUGINS_USE` permission from the roles (plugin-service checks it on its user routes, read in the controllers), or switch the
   plugins plan feature off for the plans. Whether every chat path then refuses is **not verified here**: test on the local stack first.
6. **Last resort, code:** redeploy the previous commit with `CLAW_DEPLOY_ALLOW_ROLLBACK=1` (section 4). The schema stays; that is fine.

Every settings and app change above is audited (`OAUTH_APP_SAVED`, `OAUTH_APP_DELETED`, catalog actions); the older settings call is
logged in the service log only ([runbook-plugin-admin](runbook-plugin-admin.md#audit-log)).

## 9. When something is wrong

| Symptom                                              | Look at                                                                                                                                     |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Deploy aborts before recreating anything             | The backup step or the `.env` check printed the reason (names only). Fix, re-run; nothing moved                                             |
| plugin-service restarts in a loop                    | `docker logs claw-plugin-service`: `migrate deploy failed after 10 attempts` (database not healthy) or the config error naming the variable |
| Vendor says "redirect URI mismatch"                  | The address in the vendor console is not the one on the admin screen; also check `CLAW_HOSTNAME`                                            |
| Everyone sees "needs admin setup" after the release  | `PLUGIN_ENCRYPTION_KEY` changed, or the app rows are missing; re-enter the apps (section 5)                                                 |
| Connected, then asked to connect again after an hour | No refresh token: Google needs `access_type=offline` and `prompt=consent`                                                                   |
| The platform is offered but has no tools             | It lists tools only after sign-in: connect once, then Refresh in curation                                                                   |

Related: [runbook-platform-app-setup](runbook-platform-app-setup.md), [runbook-plugin-admin](runbook-plugin-admin.md),
[runbook-backups](runbook-backups.md), [service guide: plugin](../04-backend/service-guide-plugin.md),
[skill: connect a platform in chat](../../skills/connect-a-platform-in-chat.md),
[`scripts/ops/enter-platform-oauth-apps.mjs`](../../scripts/ops/enter-platform-oauth-apps.mjs).

## Atlassian needs its own admin's permission

The admin of each Atlassian organisation allows claw-ai.co in the domain settings of its MCP server. Until then connecting fails. A platform
is published only after it is proven in chat (2026-12-24).

## 10. Live state, 2026-12-25

Proof, per-app state and code faults: [the live check record](../qa-evidence/2026-12-24-platform-live-checks.md).

- **GitHub and Atlassian pass** one read and one write behind "allow once", and are already published. Nothing to apply.
  Atlassian still works only for organisations whose admin allows claw-ai.co (above).
- **Every app that needs a sign-in and has no connected test account stays a draft.**
- **Go-live step once an app passes** (admin session):
  `POST /api/v1/plugins/admin/curated/publish-ready` with `{"slugs": ["<slug>"], "dryRun": true}`, then the same without
  `dryRun`. Check `GET /api/v1/plugins/admin/curated/<slug>` reads `PUBLISHED` and switched on.
- **Prove it with a model that is offered tools.** OpenRouter models were not (fault 2 of the record). Check the answer at
  the vendor, never by the reply's own words (fault 3).
- **Six held-back apps, 2026-12-25** (each tried as the QA account's own server, because a draft cannot be installed).
  drawio, imagekit-devtools, squarespace (read only, no tool buys) and structurizr passed and were published. excalidraw
  and tldraw failed: their drawing only appears in the vendor's own widget, which chat does not show. Keep both drafts.
  Never publish either on a release that still offers widget-only tools to the model.
- **Where a sign-in starts, checked 2026-12-25 without signing in** (callback
  `https://claw-ai.co/api/v1/plugins/oauth/callback`). Google accepts it (a wrong one is refused before sign-in). Slack,
  Figma, Bitbucket and ClickUp show their login before checking anything, so nothing is proven there. GitLab answered with
  a bot check. ClickUp's MCP server refuses our ClickUp app's client id: it issues its own on registration.
- **Slack needs two places.** In the Slack app: turn on the MCP server (Agents), add the callback under OAuth and
  Permissions > Redirect URLs, add the user scopes of the seed. In ClawAI: the two addresses
  `https://slack.com/oauth/v2_user/authorize` and `https://slack.com/api/oauth.v2.user.access` on the `slack` app; the
  admin screen has no fields for them: the entry script writes both for `slack` by itself (run it again with
  `--only slack --apply`; it reports `sign-in addresses`). Slack lets only internal or
  Marketplace apps use its server, so "everyone" needs a Marketplace listing.
- **Google** also needs each Workspace MCP service enabled, and "Use this client for an AI-powered agent" ticked on the
  OAuth client. **Figma** admits only clients in its MCP catalog (there is a waitlist).
- **Slack cannot connect yet** (fault 4). Microsoft 365, Fabric IQ, HubSpot, Figma, Dropbox and Asana have no OAuth app.
  Google waits for app verification.

## 11. Publish list, 2026-12-25

The rule (owner): an app is shown to all users only after one live read, and one change that asks permission, have
passed. An app with no tool that changes anything needs the read only. Google also waits for verification. A publish
dry run that says `READY` is **not** a proof.

**Never press "Check and publish ready platforms", or call `publish-ready` without `slugs`.** It publishes every draft
whose dry run is ready, over a hundred, the Google apps included.

Published and proven (17): `github`, `atlassian`, `drawio`, `imagekit-devtools`, `squarespace`, `structurizr`
(read and change in chat), and `astro-docs`, `aws-knowledge`, `cloudflare-docs`, `context7`, `deepwiki`,
`discord-docs`, `docker-docs`, `microsoft-learn`, `openai-docs`, `postgresql-docs`, `twilio-docs` (documentation
look-ups; read proof). **Nothing else is ready to publish today.**

| Drafts                                       | Apps                                                                                                                                                                                                           | Proof still needed, then `publish-ready` with that slug                                                                                          |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sign-in by discovery (90)                    | every draft not named in another row                                                                                                                                                                           | A vendor test account. Add the app's address as the test account's own server, sign in, one read, one change allowed once and seen at the vendor |
| Pasted token or key (14)                     | `bitrise`, `checkly`, `cockroachdb-cloud`, `google-developer-knowledge`, `google-stitch`, `guru`, `motherduck`, `paddle-sandbox`, `render`, `revenuecat`, `terraform`, `weights-and-biases`, `wrike`, `zapier` | The same, with the vendor's token                                                                                                                |
| Google (9)                                   | `gmail`, `google-calendar`, `google-chat`, `google-contacts`, `google-docs`, `google-drive`, `google-sheets`, `google-slides`, `google-tasks`                                                                  | Google app verification, a listed test user, one read, one change                                                                                |
| Slack (1)                                    | `slack`                                                                                                                                                                                                        | The Slack app steps in section 10, the script run for the two addresses, a test workspace, one read, one change                                  |
| No OAuth app of ours (6)                     | `asana`, `dropbox`, `fabric-iq`, `figma`, `hubspot`, `microsoft-365`                                                                                                                                           | Create the app at the vendor, save it, a test account, one read, one change                                                                      |
| Drawing only in the vendor's widget (2)      | `excalidraw`, `tldraw`                                                                                                                                                                                         | Keep hidden: chat shows no widget                                                                                                                |
| Sign-in refused by the same-origin rule (11) | `apify`, `close`, `descript`, `incident-io`, `mermaid-chart`, `planetscale`, `read-ai`, `semgrep`, `teamwork`, `turso`, `whimsical`                                                                            | Keep hidden until a security review changes the rule                                                                                             |
| No verified server address (6)               | `bright-data`, `firecrawl`, `honeycomb`, `mem0`, `new-relic`, `sourcegraph`                                                                                                                                    | Find the vendor's address first                                                                                                                  |

**Why these apps are hidden:** nobody has proven that they work.

**Apps that use our own OAuth app, 2026-12-25.** A draft cannot be installed, even by an admin, so their chat proof can
only happen after publishing. The owner's answer was to show them to everyone and try them with several plans. It was
applied only where Connect would work for an ordinary user, and **nothing qualified**, so nothing new was published:

| Apps                                                                                                                                          | Client saved on production | What it lacks before publishing                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `gmail`, `google-calendar`, `google-chat`, `google-contacts`, `google-docs`, `google-drive`, `google-sheets`, `google-slides`, `google-tasks` | yes (`google`)             | Google's app verification. Google accepts our client and callback before sign-in, but an unverified app blocks or warns ordinary users after it, which only a person signing in can see. Also to confirm in the Google console: the APIs and their MCP services are enabled, and the publishing status |
| `slack`                                                                                                                                       | yes (`slack`)              | The two sign-in addresses (run the script), the callback, scopes and MCP switch in the Slack app, and a Marketplace listing (Slack serves only internal or Marketplace apps)                                                                                                                           |
| `asana`, `dropbox`, `fabric-iq`, `figma`, `hubspot`, `microsoft-365`                                                                          | no                         | The app itself                                                                                                                                                                                                                                                                                         |

**Owner, at the vendor page:** in the Google console read Audience > Publishing status and start verification; in the
Slack app do the steps of section 10. To publish Google anyway, knowing users may be blocked, name the nine slugs in
`publish-ready`; switch one off with `PATCH /api/v1/plugins/admin/curated/<slug>/state` `{"enabled": false}`.

**Plan test, 2026-12-25** (admin, Pro, Starter, Free, Unlimited; API only, no chat, no paid call): every account saw the
same 20 catalogue entries (17 published here plus 3 built-in); `gmail`, `google-drive`, `slack`, `figma` and
`excalidraw` answered 404 in the catalogue; installing `gmail` or `slack` answered 409 `PLUGIN_UNAVAILABLE`; installing
`deepwiki` answered 201. GitHub Connect (Starter, Free, Unlimited) answered 200 and reached GitHub's login with the
claw-ai.co callback; admin and Pro already had GitHub installed and were not touched. Test installs were removed.
