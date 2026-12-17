# Runbook: the deep research worker (`claw-research-worker`)

Deep research jobs (ADR-253) run in their own container so they can never slow the API. It is research-service's image
with `RESEARCH_ROLE=worker`: no HTTP server, no published port, 1 CPU, 2 GB, no extra swap. Design:
[docker-guide](../08-runtime-devops/docker-guide.md), role table in `apps/claw-research-service/src/common/enums/research-role.enum.ts`.

## Health and logs

- Health is a heartbeat file the process touches every 10 s; Docker marks it unhealthy when the file is over 60 s old.
  `docker ps` shows `claw-research-worker (healthy)`. It cannot be reached over HTTP, and the status page does not
  show it yet: the Docker health state is the only signal.
- Logs: `docker logs claw-research-worker`. Lines start with `research.deep`: `claimed`, `finished`, `pages`,
  `memory pause above=...MB: no new work`, `job worker not started in this role` (an `api` process, expected).

## Symptoms

| Symptom                                                                        | Cause                                                                                         | Action                                                                                                |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Queued jobs never start                                                        | worker down, role wrong, or the platform switch is off                                        | `docker ps`; check `RESEARCH_ROLE=worker` (`docker inspect`); check the research jobs settings screen |
| Container refuses to boot: `RESEARCH_ROLE must be api or worker in production` | compose lost the role                                                                         | restore it in `docker/docker-compose.prod.services.yml`; never put it in `.env`                       |
| `memory pause` lines repeat                                                    | resident memory above `research.deepWorker.memoryPauseMb`                                     | jobs wait, none fail; lower `fetchesPerJob` or `jobsAtOnce`, or raise the pause below 2 GB            |
| Jobs restart after a deploy                                                    | expected: SIGTERM hands them back at once and the new worker resumes from the last checkpoint | none                                                                                                  |
| Job stuck `RUNNING` with no worker                                             | the worker was killed without SIGTERM (OOM)                                                   | the lease runs out (`research.deepWorker.leaseMs`, 2 min) and the next worker resumes it              |

## Limits (admin settings, scope `research`, group "Deep research worker")

`jobsAtOnce` (1), `fetchesPerJob`, `fetchesTotal`, `headlessPageSharePercent` (100 = unlimited), `memoryPauseMb`,
`memoryWaitMs`, `tickMs`, `leaseMs`, `sweepIntervalMs`, `backoffBaseMs`, `backoffMaxMs`. A change applies within one tick
(5 s); no restart. The platform-wide limit on the research jobs screen still applies (the lower of the two wins).

## Restart

`docker compose ... restart research-worker` is safe: jobs go back to the queue and resume. Never run two worker
containers against one database without raising `jobsAtOnce` knowingly: each takes jobs up to its own limit.
