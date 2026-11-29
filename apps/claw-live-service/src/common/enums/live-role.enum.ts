/**
 * Which part of the service a process runs (`LIVE_ROLE`). The Highlight Studio engine is long CPU
 * work on hostile media, so it runs in its own limited container (the same image) and never starves
 * live captions. A container started without the variable is `api`.
 *
 * What each role starts (the predicates live in `common/utilities/live-role.utility.ts`):
 *
 * | Loop or consumer                                              | api | highlight-worker | all |
 * | ------------------------------------------------------------- | --- | ---------------- | --- |
 * | HTTP routes, SSE, health, admin                               | yes | health only      | yes |
 * | Live run reconciler (claims Live runs every 2 s)              | yes | no               | yes |
 * | Live session reaper, orphan-run sweeper                       | yes | no               | yes |
 * | `user.deleted` consumer (Live deletion, then the Highlight    | yes | no               | yes |
 * |   purge port)                                                 |     |                  |     |
 * | Highlight engine: job claim, lease heartbeat, stage handlers, | no  | yes              | yes |
 * |   ffmpeg and yt-dlp, work-volume sweeper                      |     |                  |     |
 * | Highlight publishing: YouTube OAuth, uploader, retention row  | yes | no               | yes |
 * |   sweeper and clip-volume sweeper (they need ENCRYPTION_KEY)  |     |                  |     |
 *
 * The worker holds neither `JWT_SECRET` nor `ENCRYPTION_KEY`: the config refuses a set
 * `ENCRYPTION_KEY` for it. An exploit in a media decoder therefore cannot mint an access token or
 * read a Google refresh token.
 *
 * A loop that must not run in a role skips its own start (no timer, no subscription) and logs one
 * line; the module graph is the same in every role, so a role never changes dependency injection.
 */
export enum LiveRole {
  /** HTTP API, Live Intelligence and Highlight publishing; no Highlight engine. The default. */
  API = 'api',
  /** The Highlight Studio engine only (no Live run workers, no secrets). */
  HIGHLIGHT_WORKER = 'highlight-worker',
  /** Everything in one process (dev and small installs). */
  ALL = 'all',
}
