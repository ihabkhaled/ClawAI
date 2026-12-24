# The deploy cannot reach the server over SSH

GitHub's machine could not open SSH to the production server. First seen 2026-12-24, Release run
51619855896: six "Connection timed out" in 5.5 minutes, the server healthy and not banning it, and a
rerun 90 seconds later worked. The cause (network path between that runner and the host) was not proven.

## What happens by itself

`deploy-production.yml` runs the rollout through `deploy-attempt.yml`.

1. The first runner tries to connect 6 times (waits of 10, 20, 40, 60, 90 seconds).
2. If it never connected, nothing started on the server. The job ends green with the warning
   "Server not reached", and a second runner (another source address) tries the same 6 times.
3. The `Verdict` job is green only when one attempt reached the server and the deployment succeeded.

Both attempts run one after the other in one run, under the `clawai-production` concurrency group, and
the server lock (`.deploy/deploy.lock`) still applies, so two deploys never run at once. A failure after
the connection (build, migration, health, dropped session) is never retried.

## When the run is red with "SSH connectivity failed after 6 attempts" twice

Nothing was deployed; the previous release is still serving.

1. Open https://claw-ai.co. If it is down, this is a server outage, not a deploy problem.
2. From your machine: `ssh ClawAI uptime`. If that fails too, use the host provider's console.
3. On the server, read only: `systemctl status ssh`, `df -h /`, `uptime`, the SSH log
   (`journalctl -u ssh --since '1 hour ago'`) and whether a firewall or ban list holds the runners out.
4. Check https://www.githubstatus.com for an Actions incident.
5. When SSH answers, re-run only the failed jobs (`gh run rerun <run-id> --failed`), or dispatch
   `deploy-production` with the release commit SHA. Never re-run all jobs of a `Release` run: the
   release already exists, so the deployment is skipped and the run ends green with nothing shipped.

## When the log says the transport dropped after the deployment started

That is a different failure and is not retried. Read `.deploy/status.json` on the server first
([PRODUCTION_DEPLOYMENT.md](../PRODUCTION_DEPLOYMENT.md)).
