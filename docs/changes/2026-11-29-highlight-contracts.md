# Highlight Studio foundations: the rules, the tables and a safer split of live-service

**What people see.** Nothing yet. Highlight Studio (turn a long video into highlight clips) stays switched off and
has no page, no button and no route. This change lays the ground the next steps are built on.

**Live-service now has roles.** One image can run as the API (live captions and summaries, the default), as the
Highlight Studio worker (the heavy video work, in production its own boxed-in container) or as both in one process
(development). The Live background work (claiming runs, closing idle sessions, the sweeper, the account-deletion
listener) runs only in the API and the all-in-one process, with identical behaviour in both; 12 tests prove it. The
worker no longer needs the login signing secret and refuses to start if it is given the encryption key, so a hostile
video that breaks the video decoder cannot sign a login or read a YouTube token. A container with no role set is the
API, never the worker. Shutdown now closes open live streams, so a restart no longer waits ten seconds and ends with a
forced kill.

**The data model.** 25 new `highlight_*` tables (jobs, steps, clips, YouTube uploads, money rows, the policy) in two
migrations that only add things. A job's steps can run in waves; the daily YouTube upload count per user survives
deleting jobs; a model's answer is stored under its request id, so a retried step never pays twice. The policy is
seeded with the feature **off**, YouTube uploads off, and the owner's numbers: 12,000 micro-USD per source minute and
30,000 per clip, a plan table from Free (1 job a month, 15 minutes, 3 clips, 720p, paid by the platform) to Unlimited, a
$50 default and $100 maximum spend per job, and source files kept 24 hours, clips 7 days.

**Rules written down for the next steps.** Having the permission never opens the feature by itself: the policy does. A
switched-off feature stops new work and running jobs but people can still read, download and delete their own
clips; a switched-off plan only blocks new jobs. Spend is reserved before each paid call, and a cost the provider does
not disclose counts at its maximum. Text written by a model is length-checked before it is scanned, so a hostile
reply cannot freeze the service: a 128,000-character bracket pump took 4.4 seconds through the old chain and takes
0.1 millisecond now.

**Account deletion.** When someone deletes their account, live-service removes the Live data and then asks the
Highlight Studio clean-up (once it exists) to remove the rest. If that fails, the event is retried; nothing is left
half done without a retry.

**Notifications and permissions.** Three new notification kinds (clips ready, job failed, YouTube needs reconnecting)
in 13 languages, carrying only a count, never a video title or a link. Two new permissions: everyone gets
`HIGHLIGHTS_USE`, admins also get `ADMIN_HIGHLIGHTS_MANAGE`. The role permission list no longer has a fixed cap of 100
(the catalogue was at 98): it is as large as the catalogue, so saving a role that holds every permission cannot start
failing when a permission is added.

**For operators.** `LIVE_ROLE` is new (`api` by default; compose sets it per container). Live-service reads
`ENCRYPTION_KEY` (64 hex characters) and refuses to boot with a malformed one; the worker must not have it. Nothing to
do on an existing install except deploy: the migrations and the seed run with the API container. Do not deploy the
worker container ahead of the worker code (see the Highlight worker runbook).

**Still to build.** The engine, the routes and the screens, the billing producers, the YouTube upload, the deletion
clean-up and the persisted spend reservations. Until they land, `GET /api/v1/highlights/config` answers 404.
