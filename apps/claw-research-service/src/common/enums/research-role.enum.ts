/**
 * Which part of research-service a process runs (`RESEARCH_ROLE`). Deep research jobs are long
 * work, so they run in their own limited container (the same image) and never slow the API.
 *
 * | Loop or consumer                                         | api | worker                 | all |
 * | -------------------------------------------------------- | --- | ---------------------- | --- |
 * | HTTP routes, health, admin                               | yes | no (heartbeat file)    | yes |
 * | Deep job worker (claim, slices, lease, finished sweep)   | no  | yes                    | yes |
 * | Seeds, stale-run sweep, retention sweeps, `user.deleted` | yes | no                     | yes |
 *
 * A process started without the variable is `all` in development and tests (today's behaviour on a
 * plain local run). Production refuses to boot without it, and refuses `all`: the two production
 * containers set `api` and `worker` explicitly, so a deploy can never leave jobs with no runner
 * or with two kinds of runner.
 */
export enum ResearchRole {
  /** HTTP API and the housekeeping loops; no job worker. */
  API = 'api',
  /** The deep research job worker only: no server, a heartbeat file for its health check. */
  WORKER = 'worker',
  /** Everything in one process (development and tests). */
  ALL = 'all',
}
