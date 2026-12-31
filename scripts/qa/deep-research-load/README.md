# Deep research heavy load and crash lane

Real auth-service and research-service (one api, two workers), real PostgreSQL, Redis and RabbitMQ. Search engines, web
pages, models, routing, connector and chat are fakes. Both Docker networks are `--internal`: nothing leaves the machine
and no provider is paid. Every container and network is named `claw-drload-*`.

```bash
bash scripts/qa/deep-research-load/run.sh all                 # build, start, every scenario, remove
bash scripts/qa/deep-research-load/run.sh build && bash scripts/qa/deep-research-load/run.sh up
bash scripts/qa/deep-research-load/run.sh scenarios burst     # one or more scenarios
bash scripts/qa/deep-research-load/run.sh down
```

Needs local `claw-auth-service:latest` and `claw-research-service:latest` images to build on; if one carries no vitest
or vite it still works, the lane only runs the built service. Override with `DRLOAD_AUTH_BASE` / `DRLOAD_RESEARCH_BASE`.

| Scenario  | What it proves                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------- |
| `double`  | the same message pressed 30 times gives one job and one admission                                 |
| `flood`   | 200 starts at once: queue bound, one active job per user, no 5xx                                  |
| `burst`   | 100 users at once: each accepted and finished, or refused with no hold; start latency percentiles |
| `perUser` | active and daily start limits under two bursts                                                    |
| `cancels` | cancels while queued and running, repeated and racing the start                                   |
| `paid`    | bought budgets double pressed and cancelled: charged once, the rest returned once                 |
| `crash`   | workers and auth-service killed mid-run, then the api: no lost job, no orphan hold                |
| `deleted` | jobs end while auth-service is down, the owner deletes them: each charge stays a charge           |
| `auth`    | admit and settle races on auth-service alone (also a fully concurrent burst)                      |

After a scenario both databases are compared: every ended job settled, money out of each wallet equals what delivered and
live jobs keep, no duplicate source, no held research money. A run fails on any `FAIL` or `CRASH` line.

A start answered 503 is pressed again (up to 30 times) and the run prints how many there were. That number is the
capacity reading: the plan lookup has a 3 s budget, so a few hundred simultaneous starts are partly refused, with
nothing held or charged.

Limits of the fakes: no report writer (one scenario seeds a made-up report), no browser, no gateway, price rule 1 only.
