# Runbook: switch on Highlight Studio's YouTube upload

Optional "upload to my YouTube". It is built and rehearsed against a fake Google
(`highlight-youtube-rehearsal.spec.ts`). **It has never run against the real Google.** Nothing here needs an env var or
a deploy once the code is live: the keys are entered on an admin screen.

Google's console pages and rules change. The Google facts below were read from Google's public documentation on
2026-11-30; check them again if a screen does not match.

## Before you start

| Check                         | How                                                                                                                                                       |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The public site is used       | Google refuses a redirect address on `claw.local` (the host must have a public suffix), so the real test runs on `https://claw-ai.co`.                    |
| The server can store a secret | Open the admin screen (step 6). If it says "The server has no encryption key", `ENCRYPTION_KEY` is missing for `live-service`.                            |
| The address is right          | The admin screen shows the redirect address, built from `CLAW_HOSTNAME`. On production it must read exactly the line in step 5.                           |
| Privacy policy                | Done (2026-12-02): the public `/privacy` page has a "YouTube and Google sign-in" section in 13 languages (see "Before Google's review"). Deploy it first. |

## In the Google Cloud console (console.cloud.google.com)

1. Create or choose a project.
2. **APIs and services > Library**: enable **YouTube Data API v3**. If you skip this, connecting a channel answers
   "YouTube upload is not set up".
3. **Google Auth Platform > Branding**: app name (ClawAI), support email, home page `https://claw-ai.co`, privacy
   policy `https://claw-ai.co/privacy`, terms `https://claw-ai.co/terms`, authorised domain `claw-ai.co`, a developer
   contact email.
4. **Audience**: user type **External**. While you test, add your own Google account under **Test users**.
   **Data access > Add or remove scopes**: add exactly these two and nothing else.

   ```text
   https://www.googleapis.com/auth/youtube.upload
   https://www.googleapis.com/auth/youtube.readonly
   ```

5. **Clients > Create client**: type **Web application**. Under **Authorised redirect URIs** add exactly this (no
   trailing slash, no language prefix such as `/en`). No JavaScript origin is needed.

   ```text
   https://claw-ai.co/highlights/youtube/callback
   ```

   Copy the **client ID** and the **client secret** now; the console may not show the secret again. Never paste the
   secret into a chat, a ticket or a file in the repository.

## In ClawAI

6. Open `https://claw-ai.co/en/admin/highlights`, section **Google app for YouTube upload**.
7. Paste **OAuth client ID** and **OAuth client secret**, turn on **Use this app**, press **Save**. The badge must read
   "Configured and switched on". The secret is write-only: it is encrypted and never shown again. Leave the box empty on
   a later save to keep it. A different client ID always needs its secret.
8. In the policy on the same page turn on **Allow YouTube uploads** and save. **Highlight Studio is on** must be on too,
   and **Emergency stop** off. Check **YouTube uploads per day (platform)** and
   **YouTube uploads per user per day**.

Then ask for the test. Do not announce the feature before it has passed.

## The test with real keys (what will be checked)

1. Sign in as a normal user, open `/highlights`, **Connect YouTube**, accept both permissions. Expect "Connected to
   <channel>".
2. Upload one clip of a **non-YouTube** source as **Private**. Expect queued, processing, published; the video is
   private in YouTube Studio, with the three declarations as answered and no subscriber notification.
3. Press "Deny" at Google once: the page must say the sign-in was cancelled.
4. Untick one permission once: the connect must be refused and nothing stored.
5. Remove ClawAI at `https://security.google.com/settings/security/permissions`, then upload: the channel must ask to be
   reconnected and the upload must wait, not fail.
6. **Disconnect** in ClawAI: the channel disappears and the app is gone from the Google account's list.
7. Read the `live-service` and nginx logs for the test window: no client secret, token, `code=`, `state=` or upload
   address.

## Google's limits you will meet

- **Testing mode ends every connection after 7 days.** While the app's publishing status is **Testing**, refresh tokens
  expire in 7 days and only listed test users can connect. Users then see "reconnect". **Audience > Publish app** moves
  it to **In production**.
- **Unverified app.** Until Google verifies it, users see an "unverified app" warning and at most 100 new users in
  total can connect.
- **Upload quota.** `videos.insert` has its own bucket, 100 uploads a day for the whole project by default; the other
  calls share 10,000 units a day. ClawAI counts per Pacific day. A call Google refused still counts. More quota needs
  YouTube's audit form: `https://support.google.com/youtube/contact/yt_api_form`.
- **Private lock on unverified projects.** Google's revision history (entry of 2026-11-02) says uploads from unverified
  API projects are no longer forced to private. It also means an upload with no visibility would be public. ClawAI
  always sends one: an automatic upload sends the visibility the user chose for the job (private by default, ADR-270), and both forms start on Private. Confirm what YouTube
  Studio shows in test step 2.

## Before Google's review

Needed to remove the warning and the 100-user limit. Not needed for your own test.

1. The privacy policy at `https://claw-ai.co/privacy` must say ClawAI uses **YouTube API Services**, link the
   [YouTube Terms of Service](https://www.youtube.com/t/terms) and the
   [Google Privacy Policy](https://policies.google.com/privacy), say what is stored (channel id and name, an encrypted
   token, uploaded video ids and their visibility, refreshed or deleted within 30 days) and how to remove access (in
   ClawAI, or at the Google permissions page above). **Written 2026-12-02**, in all 13 languages, as the last section
   of `/privacy` (`youtube-privacy-section.constants.ts`; see
   [seo-content-architecture](../05-frontend/seo-content-architecture.md)). It reaches `claw-ai.co` only after the next
   deploy: open `https://claw-ai.co/privacy` and check it before you submit.
2. Verify the domain `claw-ai.co` in Google Search Console with an account that owns the project.
3. Publish the app, then **Verification centre**: justify both scopes.
   - `youtube.upload`: uploads a clip the user chose, to the user's own channel.
   - `youtube.readonly`: reads the connected channel's id and name, and whether an uploaded video was processed or
     rejected.
4. Record an unlisted demo video: the whole consent screen with the app's name, then each scope being used.

## When something goes wrong

| What you see                                                        | Cause and fix                                                                                                                                                   |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google page `redirect_uri_mismatch`                                 | The address in the console differs from the one on the admin screen. Copy it from the screen.                                                                   |
| Google page `access_blocked` / `access_denied` in Testing           | The account is not in **Test users**.                                                                                                                           |
| Connect says upload is not set up; log `reason=invalid_client`      | Wrong client ID or secret. Save both again.                                                                                                                     |
| Connect says upload is not set up; log `reason=accessNotConfigured` | YouTube Data API v3 is not enabled (step 2).                                                                                                                    |
| "This Google account has no YouTube channel"                        | Create a channel on that account, or pick another account.                                                                                                      |
| Connect refused for a missing permission                            | The user unticked `youtube.upload` or `youtube.readonly`. Connect again and allow both. (`youtube.download` is optional.)                                       |
| Every channel asks to reconnect after a week                        | The app is still in **Testing**.                                                                                                                                |
| Every channel asks to reconnect after you changed the client ID     | Expected: old connections belong to the old client.                                                                                                             |
| Uploads sit in "waiting" with a daily limit                         | The platform or user cap, or Google's quota. They start again after midnight Pacific, but only while the job's results live (2 hours, ADR-249); then they fail. |
| Upload ends "outcome unknown"                                       | YouTube may have the video. The user checks YouTube Studio. Never re-queue it by hand.                                                                          |

**Clips of the user's own YouTube video (ADR-258).** A finished job made from a YouTube link offers "Upload all to YouTube"
only when the user has a connected channel, and an upload is refused with `HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED` unless
YouTube (`videos.list`, quota 1, once per job and channel) names that channel as the video's owner. "We could not confirm that
this video is on your connected channel" (`HIGHLIGHT_YOUTUBE_OWNERSHIP_UNVERIFIED`, ADR-260) on such a job means the check could
not be made (YouTube error or quota); it is tried again, never allowed. Migration
`20261202170000` adds `highlight_jobs.source_channel_id`: deploy it with the live-service image, no data step.

**Pick one of my YouTube videos and auto-upload at creation (ADR-260).** The wizard lists the connected channel's own uploads
(`GET /highlights/youtube/videos`, about 3 Google quota units a page, only when the user opens the list; nothing is stored).
A user with a connected channel can also tick "upload when ready" for a YouTube link; if the video turns out not to be on that
channel nothing is uploaded and the job page says so. Migration `20261203110000` adds `highlight_jobs.auto_upload_note`
(nullable): deploy it with the live-service image, no data step. Nothing to enter in the Google console.

The picker's **Live streams** tab (`GET /highlights/youtube/live-streams`, ADR-260 amendment) uses the same
`youtube.readonly` scope and YouTube Data API v3, about 3 quota units a page: nothing new in the Google console and no
reconnect. A channel without live streaming sees "Live streaming is not enabled on this YouTube channel".

**Switch it off:** turn off **Use this app** or **Allow YouTube uploads**, or turn on **Emergency stop**. Waiting
uploads are held, and fail when their job's download time ends (ADR-249). Users can still disconnect their channels
and cancel uploads.

## The experimental youtube.download scope

Google's console and consent screen offer `https://www.googleapis.com/auth/youtube.download` ("Download your public
YouTube videos") for our OAuth client (owner, 2026-12-02). It is **not** in Google's published API definition
(revision 20261201 lists only `youtube`, `youtube.readonly`, `youtube.force-ssl`, `youtube.upload`,
`youtube.channel-memberships.creator`, `youtubepartner` and `youtubepartner-channel-audit`) and no published method
accepts it. ClawAI can ask for it, and does nothing else with it.

- **Off by default.** The admin Highlight policy has a switch, "Ask for the experimental YouTube download permission
  when a user connects a channel". Absent or off, the sign-in request is exactly what it always was. Turn it on only
  after you added the scope under **Data access** in the console (it is not one of the two in step 4).
- **What a user sees when it is on:** one extra permission on Google's screen, **optional**: a user who unticks it
  still connects with the two we need. A channel that granted it shows one small line on the YouTube card.
- **What ClawAI does with it:** nothing. After a connect that granted it, one call to Google's public token check
  (`https://oauth2.googleapis.com/tokeninfo`, the token in the POST body) confirms the token carries it, and the log
  line `download permission check verified=true|false` is the only trace. There is no download path, and no
  unpublished Google address is called.
- **Review risk:** Google's verification may ask why the scope is requested and why the privacy policy does not
  describe it. A truthful answer today is "experimental, not used yet"; the safe move before review is to leave the
  switch off, or remove the scope from **Data access**, so the consent screen lists only what the product uses.
- **Rollback caution:** saving the switch writes a policy key that an older live-service refuses (the Highlight
  policy schema is strict). Do not turn it on until a rollback past this release is no longer wanted; to undo, roll
  the policy back to the previous version (admin screen, **Roll back**) instead of only unticking it if an older
  image must run.
- **Earlier connections:** channels connected earlier keep their two scopes; they do not gain the permission until they reconnect.

## Rehearsing without Google

`apps/claw-live-service/src/modules/highlights/youtube/__tests__/highlight-youtube-rehearsal.spec.ts` runs the whole
journey against a fake Google that exists only in tests. With `HIGHLIGHT_PG_SPEC_OWNER_URL` set to a **throwaway**
database that has the live-service migrations, it also runs on real Postgres (it refuses `claw_live` and deletes the
YouTube rows). The product itself cannot be pointed at another host: the Google addresses are constants.
