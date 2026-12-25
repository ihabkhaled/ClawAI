# QA evidence - platform-live-checks

Batch: platform-live-checks
Date: 2026-12-24
Commits: docs only
Verdict: PARTIAL

Owner decision of 2026-12-24: each outside app is shown to all users as soon as it passes live (one read, and one write that asks
first). This record says which pass on claw-ai.co. No app was published or hidden, nothing was connected, no sign-in was made.

## Result

| App       | Already shown to users | Read | Write after "allow once" | Refused permission                  | Passes                                |
| --------- | ---------------------- | ---- | ------------------------ | ----------------------------------- | ------------------------------------- |
| GitHub    | yes                    | PASS | PASS                     | PASS                                | yes, with faults 1 to 3               |
| Atlassian | yes                    | PASS | PASS                     | not run on Jira (same consent path) | yes, on a site that allows claw-ai.co |

No other app has a connected test account, so no other app passes.

### GitHub (private throwaway repository `ihabkhaled/clawai-throwaway-1224` only)

- Read: card `get_file_contents` (READ), allowed once, the answer listed `README.md`, matching `gh api .../contents`.
- Write: card `create_or_update_file` (WRITE), allowed once; `gh api .../commits` shows one new commit `0884f421`
  "Add w1-check.txt" on `main`.
- Refused: card `issue_write` (WRITE), answered DENY (`DENIED`); no issue, commit or file appeared. The answer said "an error"
  instead of "you refused".

### Jira (test site `ihabkhaled94.atlassian.net`)

- Read: project `SCRUM` ("ClawAI") found; newest item `SCRUM-3` read.
- Write: card `createjiraissue` (WRITE), allowed once; a second search shows one issue `SCRUM-4` "claw smoke test w1". The turn
  also reports the run ledger stopping a repeat ("It was not made again").
- `discover` and `executeread` ask as changes (as seeded).

### Every other app (157 catalogue entries; production admin API, read-only, plus a publish dry run)

Published: `github`, `atlassian` (shown to all users), and `qa8-deepwiki` (a QA entry, switched off). The other 154 are drafts,
so hidden. OAuth apps saved with a secret: `github`, `google`, `slack`. Connected test accounts: only GitHub and Atlassian, on the
admin QA account; the four other QA accounts have none. Accounts outside the QA list were not looked at.

| State                                                                                    | Apps                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | What is missing                                                                                                     |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Google, app and secret saved (9)                                                         | gmail, google-calendar, google-chat, google-contacts, google-docs, google-drive, google-sheets, google-slides, google-tasks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Google app verification (owner decision), then a connect by a listed test user and the two-step chat proof          |
| Public, no sign-in; passes the publish dry run (17)                                      | astro-docs, aws-knowledge, cloudflare-docs, context7, deepwiki, discord-docs, docker-docs, drawio, excalidraw, imagekit-devtools, microsoft-learn, openai-docs, postgresql-docs, squarespace, structurizr, tldraw, twilio-docs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | A test account at the vendor connected in ClawAI, then the two-step chat proof (no account needed; chat proof only) |
| Sign-in by discovery (no app, no key); passes the publish dry run (90)                   | 21st-dev, airbyte, airtable, algolia, appwrite, attio, balsamiq, basecamp, better-stack, browserstack, buildkite, calendly, canva, circleci, clerk, clickhouse-cloud, clickup, cloudflare, cloudflare-browser, cloudinary, craft, cypress-cloud, digitalocean, eraser, evernote, exa, fastmail, fireflies, fivetran, fly-io, framer, gitbook, gitlab, grafana-cloud, granola, hugging-face, icons8, imagekit, launchdarkly, linear, lottiefiles, lucid, magic-patterns, mailchimp, make, mintlify, miro, mobbin, monday, neon, netlify, notion, otter, paddle, pandadoc, penpot, plane, posthog, postman, prisma, productboard, pulumi, railway, readme, resend, rootly, runway, sanity, sauce-labs, semaphore, sentry, shortcut, socket, square, statsig, stripe, supabase, superhuman-docs, supernova, swagger, synthesia, tavily, testmu-ai, todoist, trello, upstash, webflow, wix, wordpress-com, workos | A test account at the vendor connected in ClawAI, then the two-step chat proof                                      |
| User pastes their own token or key; passes the publish dry run (14)                      | bitrise, checkly, cockroachdb-cloud, google-developer-knowledge, google-stitch, guru, motherduck, paddle-sandbox, render, revenuecat, terraform, weights-and-biases, wrike, zapier                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | A test account at the vendor connected in ClawAI, then the two-step chat proof                                      |
| Needs an OAuth app we do not have (6)                                                    | asana, dropbox, fabric-iq, figma, hubspot, microsoft-365                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Create the app at the vendor, save it under Admin > Plugins > OAuth apps, connect a test account                    |
| Sign-in data refused by our same-origin rule (12); Slack has a saved app                 | apify, close, descript, incident-io, mermaid-chart, planetscale, read-ai, semgrep, slack, teamwork, turso, whimsical                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Cannot connect. Slack: see "Code faults". The rest stay hidden (security rule)                                      |
| No verified server address (6)                                                           | bright-data, firecrawl, honeycomb, mem0, new-relic, sourcegraph                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Find the vendor MCP address (firecrawl reads as switched on while still a draft)                                    |
| A dry-run "ready" means the server answers and sign-in looks possible. It is not a pass. |

## Code faults found

State on 2026-12-24, in code with specs, not yet re-tested live: 1 fixed; 2 fixed; 3 the server now marks a turn with no
change (`platformNoChange`), the screen line is still to add; 4 fixed in code, the two Slack addresses still to save;
5 cause found (the model answered nothing after a tool result) and handled; 6 guarded for automatic research here, the
search-first part is another change. Details: [platform tools guide](../04-backend/service-guide-chat-platform-tools.md).
The text below is the record as first written.

1. **A file-worded platform request drops the user's model.** "add a file ... commit to main" with a picked DeepSeek model was
   answered by `mimo-v2.6-pro`. Cause: `withoutFileRouting` in `chat-messages.service.ts` replaces the file route with
   `fileWriters()[0]`. Fix: use `payload.fileWriter` (the manual pick) first: `const [chat] = payload.fileWriter ?
[payload.fileWriter] : await this.chatExecutionManager.fileWriters();`, with a spec.
2. **OpenRouter models are offered no platform tools.** OpenRouter turns carried 2,221 and 2,971 input tokens against about
   17,000 with tools. Cause (read from code): `OPENROUTER` is not in `PROVIDER_TOOL_DIALECT_BY_PROVIDER` and only the
   coding-agent lane sets `nativeToolsProven`; the chat plugin loop never does, so the catalogue is dropped. Fix: in
   `routeProviderCall` (`chat-execution.manager.ts`) add to each plugin round's options what
   `RuntimeV2ToolLaneService.executionOptions` decides from the model's catalog row (`nativeToolsProven`), and record a
   vendor refusal the same way; with a spec for an OpenRouter model. Other preset vendors are affected the same way.
3. **The answer claims a change that never happened.** Three answers reported a commit or an issue, with a made-up commit
   address and "confirmed by the GitHub API response", with no card, no tool call and nothing at GitHub (two `mimo-v2.6-pro`,
   one `gemini-2.5-flash-lite`, in a thread that already held one such answer or a real success). Fix: add to the platform tool
   instructions "report a change only when a tool result of this turn shows it", and mark a platform turn that ran no tool on
   the message so the screen can say "no action ran". A prompt line alone is not proof; test it live.
4. **Slack cannot sign in.** `mcp.slack.com` names `slack.com` for authorize and token, and discovery refuses another origin.
   Fix: in `canSignIn` (`platform-publish.service.ts`) return true when the admin app has both `authorizeUrl` and `tokenUrl`,
   then set on the `slack` app `https://slack.com/oauth/v2_user/authorize` and `https://slack.com/api/oauth.v2.user.access`
   (from Slack's public metadata). The app addresses already win at sign-in (`addressesFor`). Real sign-in not tried.
5. **A picked `gemini-2.5-flash-lite` with tools fell back to `gemini-3.5-flash` on every Jira turn** (`usedFallback` true,
   about 15 times the input price), and one DeepSeek read fell back to `gemini-2.5-flash-lite`. Cause not known: the server logs
   were not read.
6. **The words "live" and "now" send a platform change to web search first** (`fresh_info_marker_matched`; `w1-live-check.txt`
   was enough). Tools still ran on other models; the user's repository name goes to web search for nothing. Fix: skip
   `maybeRunSearchFirst` when the turn has platform references.

## Re-test (2026-12-24, after the fixes were deployed)

Chat through the API with the admin QA account, model OpenRouter `deepseek-v4.1-flash-1214` unless named. Writes went only
to the throwaway repository and the `SCRUM` test project, and were confirmed at the vendor.

| Fault of the first run                       | Result on production                                                                                                                                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. File wording drops the picked model       | PASS: the file-worded commit (`a93d418`) was answered by the picked model                                                                                                                         |
| 2. No tools on OpenRouter                    | PASS: GitHub and Jira reads and writes ran                                                                                                                                                        |
| 3. A change is claimed that never ran        | PASS for changes: refused, failed and allowed writes were reported truthfully; the "Nothing was changed" line shows on screen (headless browser). FAIL for a read: see new fault B                |
| 4. Slack                                     | not tested (left to the lead)                                                                                                                                                                     |
| 5. `gemini-2.5-flash-lite` silent after tool | PASS: two Jira turns, no fallback                                                                                                                                                                 |
| 6. Web search on a platform turn             | FAIL: automatic research is skipped, but the search-first step still ran with the whole message (repository name included) on the file-worded commit; that half of the fix is not in this release |

Permission: every write showed a card first; "deny" changed nothing at GitHub or Jira; "allow once" made one commit and one
item (`SCRUM-5`). Compare with automatic research made no research run.

New faults:

- A. "Jira" alone does not name the app. The connected app is matched by its whole name ("Atlassian (Jira, Confluence,
  Bitbucket)") or slug, so "Use Jira: ..." got no Jira tools and its words went to web research; the answer came from the web.
  Places: `platform-need.utility.ts`, `private-work.utility.ts`, `platform-first.utility.ts` (chat-service).
- B. A failed read is answered as fact: `getjiraissue` failed and the answer (`gemini-2.5-flash-lite`) still stated the status.
  The only line under it says nothing was changed.
- C. In Compare, one model mistyped the tool's `targetId` and its whole lane failed with the raw error
  (`provider-tool-translation.utility.ts`).

The 17 public apps with no sign-in: each vendor address was added as the QA account's own server, one small read ran in chat
behind "allow once", and the server and thread were removed. All 17 PASS: astro-docs, aws-knowledge, cloudflare-docs,
context7, deepwiki, discord-docs, docker-docs, drawio, excalidraw, imagekit-devtools, microsoft-learn, openai-docs,
postgresql-docs, squarespace, structurizr, tldraw, twilio-docs. All 17 also read READY in a publish dry run. They are still
drafts: nothing was published.

Spend of the re-test: about 0.03 US dollars in usage records, no Claude model.

## Spend

About 0.21 US dollars at list price (upper figure: every token priced as input): `gemini-3.5-flash` 113,467 tokens 0.17,
`mimo-v2.6-pro` 57,895 tokens 0.025, `gemini-2.5-flash-lite` 67,658 tokens 0.007, `deepseek-v4.1-flash` 6,834 tokens 0.002
(usage rows). The credit ledger of the account shows no debit. Helper calls without a usage row are not counted. No Claude
model ran.

## Lanes

| Lane | What                                                                    | Status         | Evidence or reason                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | NOT_APPLICABLE | Only documents changed                                                                                          |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_APPLICABLE | Only documents changed                                                                                          |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | API calls on claw-ai.co (Node script); server log lines read for research and search-first                      |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Headless browser on claw-ai.co: the "Nothing was changed" line shown; cards not driven on screen                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | Only documents changed; no spec signs in to a real vendor                                                       |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | Only the admin QA account holds connections; paid and free accounts have none                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | Only documents changed                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The change wording was walked through the API for GitHub and Jira; the Arabic sentences and the screen were not |
| L09  | Product verification (it does what the owner asked, edge cases decided) | FAIL           | Re-test: faults 1, 2, 5 fixed; search-first and new faults A to C remain                                        |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Re-test: the picked model answered every turn, no fallback                                                      |
| L11  | Regression (neighbouring features still work)                           | NOT_RUN        | Only documents changed                                                                                          |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Every change showed a card first; DENY changed nothing at GitHub; no secret or sign-in used or printed          |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | Only documents changed                                                                                          |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | Only documents changed                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | This record and the go-live runbook; GitHub checks are read by the landing                                      |

## Left behind on purpose (test data)

`w1-check.txt` in the throwaway repository, Jira issue `SCRUM-4` on the test site, and the test messages in the GitHub smoke
thread. The two extra chat threads made for the refusal and Jira checks were deleted. The smoke thread's model is back to what
it was.

## Open gaps

- L05, L06, L08, L11 (NOT_RUN) and L09 (FAIL): owner of the fixes is the chat-service (search-first, faults A to C).
