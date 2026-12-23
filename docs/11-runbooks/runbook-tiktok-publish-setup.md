# Runbook: switch on Highlight Studio's TikTok posting

Optional posting of clips to the user's TikTok ([ADR-314](../13-adr/adr-314-highlight-tiktok-publishing.md)). It is built
and tested against a fake TikTok. **It has never run against the real TikTok**, and the web screens for it are a separate
change. Keys are entered on an admin screen or the admin API; no env var is needed.

TikTok's portal pages and rules change. The facts below were read from developers.tiktok.com on 2026-12-22; check them
again if a screen does not match.

## Before you start

| Check                         | How                                                                                                        |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------- |
| The public site is used       | TikTok needs `https://claw-ai.co`: it downloads the clips from it and refuses local addresses.             |
| The server can store a secret | `GET /api/v1/highlights/admin/tiktok-app` must not list `ENCRYPTION_KEY` under `missing`.                  |
| Privacy policy and terms      | `https://claw-ai.co/en/privacy` and `/en/terms` exist. The privacy page has a TikTok section.              |
| The web screens               | TikTok's review needs screen recordings of the real post form. Deploy the UI before you submit for review. |

## In the TikTok developer portal (developers.tiktok.com)

1. Sign in, **Manage apps**, **Connect an app**. Name, icon, category, terms URL `https://claw-ai.co/en/terms`, privacy URL
   `https://claw-ai.co/en/privacy`, platform **Web** with site `https://claw-ai.co`.
2. **Add products**: **Login Kit** and **Content Posting API**. In Content Posting API switch on **Direct Post**.
3. **Scopes**: `user.info.basic` and `video.publish`. Nothing else.
4. **Login Kit, Web, redirect URI**, exactly (no trailing slash, no `/en`):

   ```text
   https://claw-ai.co/highlights/tiktok/callback
   ```

5. **URL properties**: add the **domain** `claw-ai.co` and verify it with the DNS `TXT` record TikTok shows (DNS is at
   GoDaddy: add the record on the root domain). Use the domain form, not the URL-prefix form: a prefix needs a signature
   file that ClawAI does not serve. Without this every post fails with `url_ownership_unverified`.
6. Copy the **client key** and **client secret**. Never paste the secret into a chat, a ticket or a file in the repository.

## In ClawAI

7. As an administrator, open `/admin/highlights`, fill the TikTok app form (client key, secret, enabled on,
   audited off) and save (`PUT /api/v1/highlights/admin/tiktok-app`). The state must read ready, with the
   redirect address equal to step 4.
8. Highlight Studio itself must be on (policy `featureEnabled`, no kill switch).

## Sandbox: test and record the demo video before the audit

TikTok's review asks for a demo video of the real flow. A sandbox lets you record it before anything is approved
([TikTok: add a sandbox](https://developers.tiktok.com/docs/en/add-a-sandbox)).

1. On the app's page in the portal, switch to **Sandbox**, create one, and give it the same products, scopes, redirect
   URI and domain as steps 2 to 5. **Apply changes**.
2. **Sandbox settings, Target users**: add the TikTok account you will record with (up to 10, your own). It can take an
   hour to appear.
3. While the **Sandbox** toggle is on, copy the client key and secret the portal shows there.
4. Save them in ClawAI through the same admin form as production keys (`PUT /api/v1/highlights/admin/tiktok-app` until
   the screen exists), with `"enabled": true` and `"audited": false`.
5. Make the test account **private**, connect it, queue one clip as **Only me** and record: connecting, the post form
   with the nickname and the choices, the consent line, the post appearing in the account.

While TikTok has not audited the app (sandbox or not):

- only **Only me** (`SELF_ONLY`) posts are accepted, by TikTok and by ClawAI; a sandbox cannot post publicly at all;
- the TikTok account must be **private** at the time of posting;
- at most 5 accounts can post in 24 hours.

**Before you replace the sandbox keys with production keys:** disconnect every TikTok account connected in the sandbox,
then save the production key and secret, then connect again. A sign-in made with one key does not work with the other.

## Audit

**Two approvals, not one.** "Live" and "approved" in the portal is the app review: sign-in and `video.publish` work. Posting to
Everyone needs the audit as well. On 2026-12-23 an approved production app was still refused with
`unaudited_client_can_only_post_to_private_accounts`; a private **Only me** post had worked the day before.

A public video before the audit: make the account private, post as **Only me**, then make the account public and change that
post to **Everyone** in the TikTok app. Or upload the file by hand.

9. Submit the app for review, then apply for the
   [**Content Posting API audit**](https://developers.tiktok.com/application/content-posting-api) (Direct Post). TikTok checks the post form
   against its Content Sharing Guidelines.
10. **Only after TikTok says the audit passed**, save the app again with `"audited": true`. Set it earlier and TikTok
    refuses public posts with `unaudited_client_can_only_post_to_private_accounts`.

## When it goes wrong

| What you see                                | Meaning and fix                                                             |
| ------------------------------------------- | --------------------------------------------------------------------------- |
| `failReason: url_ownership_unverified`      | Step 5 is not done, or `CLAW_HOSTNAME` is another domain.                   |
| `failReason: video_pull_failed`             | TikTok could not download: check the public site, TLS and nginx.            |
| `failReason: privacy_level_option_mismatch` | The account's privacy settings changed since the post was queued.           |
| `HIGHLIGHT_TIKTOK_OUTCOME_UNKNOWN`          | No answer from TikTok. Look in the account; ClawAI never sends it again.    |
| `HIGHLIGHT_TIKTOK_HOLD_EXPIRED`             | It could not be sent within `tiktokScheduleMaxHoldHours` (app off, outage). |
| Account `REAUTH_REQUIRED`                   | The user connects the account again.                                        |

To stop all posting at once, save the app with `"enabled": false`, or use the Highlight kill switch. Waiting posts stay
queued and resume at the same pace when it is switched on again.
