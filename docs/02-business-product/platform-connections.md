# Platform connections in every chat

**Status (2026-12-23): built in one slice by five workers, never run end to end.** The honest state is in the
[QA record](../qa-evidence/2026-12-23-platform-connections-in-every-chat.md): every lane is NOT_RUN until the lead runs it. The
decision is [ADR-324](../13-adr/adr-324-a-normal-message-can-ask-to-connect-a-platform-and-then-use-it.md). The public page is
`/features/platform-connections`; its claims are limited to what is written below. **The page is held back (review K, H7):** it is built and
registered nowhere until `PLATFORM_CONNECTIONS_PUBLIC_PAGE_LAUNCHED` is set to true in
`apps/claw-frontend/src/constants/platform-connections-marketing.constants.ts`. Until then there is no sitemap, llms.txt, footer or feed entry,
no Lighthouse URL, and the route answers 404. Release it only after one request runs a change once (B1), a change asks again after text the user
did not write (H5), every chat mode shows its cards (H6, M1), Ask per tool works (H1), Stop ends a waiting approval (L1), and one real vendor
sign-in has worked; the same change adds the URL back to `lighthouserc.json` and to `content-registry.utility.test.ts`.

## What the user gets

A user writes a normal message, in any chat mode, in any language, short or vague: "open an issue for this bug in my repo", "what is
on my calendar tomorrow". ClawAI works out whether one of the platforms in its catalogue is needed.

1. **Not connected yet.** The answer waits on a **Connect** card: "To do this, ClawAI needs Fake Vendor". The user can **Connect**,
   say **Not now**, or say **Do not suggest this platform again**. Connect opens the platform's own sign-in in a new tab. When it
   finishes, the same answer goes on and uses the platform. If the user says no, or ten minutes pass, or the sign-in fails, the answer
   is written without the platform and says so plainly. The waiting answer holds no credit, and the card comes back after a reload.
2. **Connected.** The first time ClawAI would **read** from the account it asks, because that opens private data: **Allow once**,
   **Allow for this chat**, **Always allow this tool**, or **Deny**. Public tools that use no account (weather, date and math, page
   fetch) never ask for a read, except in a conversation that already holds something a stranger wrote: a public tool that reaches the web and takes free text then asks too.
3. **Changing something** asks until it was allowed; **deleting** asks every time, whatever was allowed before. After something
   written by a stranger (a web page, a mail, a ticket) is in the conversation, every change asks again, even for a tool that was
   always allowed.
4. **Control.** The **Connections** page lists the platforms by category with search, the account each is connected to, **Connect** and
   **Disconnect**, and for every tool **Ask / Always / Never**, with one switch for all reads and one for all changes. There is an
   entry in the composer's plus menu and in Settings.
5. **Every mode.** The same cards and rules work in normal chat, Compare (the page and inside a thread), Consensus, Escalation and
   the other labs that answer the user. Compare's lanes and Consensus candidates ask one identical question once, and a change runs
   once for the whole run, never once per lane. Repair, Verify, the judge and the critic get no tools.
6. **Privacy.** A local-only thread offers no platform, shows no card and sends no message text out. Tool results are treated as
   data, never as instructions.

## What an administrator does

Some platforms need an app made at the vendor, once. The admin types the client id and secret on **Admin > Plugins > OAuth apps**; the
secret is sealed and never shown again. A platform whose app is not set up shows **needs admin setup** to the administrator and is not
offered to users. **Check and publish ready platforms** reads each ready platform's tools and publishes only those that answer. The
steps are in [runbook-platform-app-setup](../11-runbooks/runbook-platform-app-setup.md). Every number (how many platforms a turn may
offer, how long a card waits, the master switch `connections.autoSuggest`) is an admin setting.

## Where it stands

| Part                                                                                                                                                                                                                                                                                                               | State, honestly                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in with an app secret, discovery, dynamic registration                                                                                                                                                                                                                                                        | Built by K1; rehearsed against the fake provider only; no real vendor tried                                                              |
| Catalogue of platforms, tool risks, read-permission rule                                                                                                                                                                                                                                                           | Built by K2; which vendors have a hosted server that accepts an ordinary app is listed in the K2 report; any other vendor is not claimed |
| Chat: need step, connect pause and resume, every surface                                                                                                                                                                                                                                                           | Built by K3; the surface-by-surface state is in [chat-surface-parity-map](../../context/chat-surface-parity-map.md)                      |
| Web: cards, connections page, admin form, 13 locales                                                                                                                                                                                                                                                               | Built by K4; screenshots and the right-to-left check are open                                                                            |
| Proof kit, specs, this page, the marketing page                                                                                                                                                                                                                                                                    | Built by K5; the headless browser specs were written and never run                                                                       |
| Review fixes (K-FIX, worker KB): Ask beats Always, withdrawing and vendor changes keep Never, local tool names, a public read asks after stranger text, curated read-only tools for 24 platforms                                                                                                                   | Built and tested with in-memory doubles; the real database, a real vendor and a real browser were not run                                |
| Review fixes (K-FIX, workers KA and KE): one change per user request across lanes, fallbacks, tiers and redelivery (run ledger); cards only for clients that send `platformCards`; outside text taints from the start; Stop ends a card wait; a limit on answers waiting on cards; zero-retention previews blanked | Built and tested with in-memory doubles and mocks; the real database, a real vendor and a real browser were not run                      |
| VS Code agent using the same connections                                                                                                                                                                                                                                                                           | Not part of this page (worker P1)                                                                                                        |

## Claims the public page may make

| Claim on the public page                                                                  | Evidence                                                                                                                 | Rule                                                                         |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Write a normal message; ClawAI asks to connect a platform it needs                        | ADR-324 decisions 1 and 2; K3 report; spec `plugin-surfaces.parity.spec.ts` (@ path today)                               | Re-verify against the QA record before launch                                |
| It asks before it reads your account and before every change; a delete asks every time    | ADR-324 decision 3; `consent-invoke.integration.spec.ts`                                                                 | No "never makes a mistake"                                                   |
| You can set Ask, Always or Never for each tool and disconnect at any time                 | K2 and K4 reports; `plugin-connections-page.spec.ts` (written, not run)                                                  | Only after the page spec has run                                             |
| Your account password is never seen by ClawAI; sign-in happens on the platform's own page | OAuth with PKCE; the callback; `oauth-connect.integration.spec.ts`                                                       | Only for platforms that sign in with OAuth; an API-key platform is different |
| Works in chat, Compare and the labs                                                       | `plugin-surfaces.parity.spec.ts` (the loop, per surface); the parity map                                                 | Name the surfaces that were proven, no more                                  |
| Named platforms                                                                           | **None until proven.** A platform is named as connectable only when it passed the local proof stack and one real sign-in | No "100+ connected", no logo wall, no superlatives about others              |
| No plan numbers                                                                           | The plugin allowance is a plan column; the page says "depends on your plan" and links to pricing                         | Rule 38 and the claim-liability section of the skill                         |

## Links

[ADR-324](../13-adr/adr-324-a-normal-message-can-ask-to-connect-a-platform-and-then-use-it.md) ·
[service guide: plugin](../04-backend/service-guide-plugin.md) · [runbook: platform apps](../11-runbooks/runbook-platform-app-setup.md) ·
[runbook: plugin admin](../11-runbooks/runbook-plugin-admin.md) · [skill](../../skills/connect-a-platform-in-chat.md) ·
[QA record](../qa-evidence/2026-12-23-platform-connections-in-every-chat.md)
