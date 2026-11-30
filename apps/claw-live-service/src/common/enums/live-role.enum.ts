/**
 * Which part of the service a process runs (`LIVE_ROLE`). The Highlight Studio engine is long CPU
 * work on hostile media, so it runs in its own limited container (the same image) and never starves
 * live captions. A container started without the variable is `api`.
 *
 * What each role starts (the predicates live in `common/utilities/live-role.utility.ts`):
 *
 * | Loop or consumer                                              | api | highlight-worker | all |
 * | ------------------------------------------------------------- | --- | ---------------- | --- |
 * | HTTP routes, SSE, health, admin                               | yes | no server at all | yes |
 * | Highlight worker gateway (ADR-237)                            | yes | no               | yes |
 * | Highlight spend recovery sweep (it holds the money)           | yes | no               | yes |
 * | Live run reconciler (claims Live runs every 2 s)              | yes | no               | yes |
 * | Live session reaper, orphan-run sweeper                       | yes | no               | yes |
 * | `user.deleted` consumer (Live deletion, then the Highlight    | yes | no               | yes |
 * |   purge port)                                                 |     |                  |     |
 * | Highlight engine: job claim, lease heartbeat, stage handlers, | no  | yes              | yes |
 * |   ffmpeg and yt-dlp, work-volume sweeper                      |     |                  |     |
 * | Highlight publishing: YouTube OAuth, uploader, retention row  | yes | no               | yes |
 * |   sweeper and clip-volume sweeper (they need ENCRYPTION_KEY)  |     |                  |     |
 *
 * The worker holds no platform secret: no inter-service token, `JWT_SECRET`, `ENCRYPTION_KEY`,
 * provider key, Redis or RabbitMQ credential, and not the database owner (the config refuses them).
 * It has its own root module (`app/highlight-worker.module.ts`) that never constructs a class which
 * needs one; whatever does goes through the API's worker gateway, and its database role is
 * restricted. `all` runs everything in one process and calls directly.
 *
 * In the `api` and `all` root module a loop that must not run in a role skips its own start (no
 * timer, no subscription) and logs one line.
 */
export enum LiveRole {
  /** HTTP API, Live Intelligence and Highlight publishing; no Highlight engine. The default. */
  API = 'api',
  /** The Highlight Studio engine only (no Live run workers, no secrets). */
  HIGHLIGHT_WORKER = 'highlight-worker',
  /** Everything in one process (dev and small installs). */
  ALL = 'all',
}
