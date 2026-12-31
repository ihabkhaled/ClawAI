# Runbook: a database that stopped before the last Prisma 7 release

Prisma 8 refuses a database that did not finish every Prisma 7 migration. It changes nothing. The way out is to
run release `v1.367.4` (the last one whose migrations the lists name) once on that database, then upgrade again. No data is moved by
hand. Background: [runbook-prisma-8-migration.md](runbook-prisma-8-migration.md),
[ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md).

Never run anything from `apps/<service>/deprecated-prisma7-migrations/`. That folder is reference only. Everything
here comes from the tag `v1.367.4`. `v1.367.5` and `v1.367.6` still ran Prisma 7 too. They add one column in research-service, which the upgrade adds by itself.

## 1. When it applies

- A server that was not updated for a while, an old backup that was restored, or an old development volume.
- Not needed when the service already ran `v1.367.4` or a later release successfully.

## 2. How to see it

The new container stops. It does not retry. `docker logs claw-<service>` shows:

```text
[entrypoint] migrating the database...
[migrate] FAILED: the database is older than the last Prisma 7 release: <N> migration(s) are not applied, first <name>. Start release v1.367.4 once on this database, then upgrade. See docs/11-runbooks/runbook-old-prisma-7-database.md
[entrypoint] migration refused — exiting
```

A second form means a Prisma 7 migration failed halfway. Read section 9 first:

```text
[migrate] FAILED: Prisma 7 migration <name> never finished. Remove its cause and mark it rolled back with release v1.367.4, start that release once on this database, then upgrade. See section 9 of docs/11-runbooks/runbook-old-prisma-7-database.md
```

## 3. Set the names and stop the service

Run on the server, in `bash`. Production lives in `/srv/clawai`. Do one service at a time.

```bash
cd /srv/clawai
SVC=auth-service        # the refused service
PG=claw-pg-auth         # its database container
APP=claw-$SVC           # chat: claw-chat-service-1
docker stop $(docker ps -aq --filter label=claw.service=$SVC)
```

Database containers: `claw-pg-` followed by `auth`, `chat`, `connector`, `routing`, `memory`, `files`, `ollama`,
`images`, `workspace`, `research`, `thread-generation`, `threads`, `plugin`, `live`, `incident`, `payments`,
`agent`, `llamacpp`, `file-generations`.

## 4. Back up first

```bash
umask 077
docker exec $PG sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > /root/$SVC-before.dump
docker exec -i $PG pg_restore -l < /root/$SVC-before.dump | grep -c 'TABLE DATA'
```

The second command must print a number above 0. The nightly backups ([runbook-backups.md](runbook-backups.md)) do
not replace this one.

## 5. Build release v1.367.4 from a clean export

Use a new, empty folder. Do not check out the tag in `/srv/clawai`.

```bash
git fetch --tags
mkdir /srv/clawai-v1.367.4
git archive v1.367.4 | tar -x -C /srv/clawai-v1.367.4
cd /srv/clawai-v1.367.4
docker build --build-arg NODE_VERSION=$(cat .nvmrc) -t clawai-v1.367.4/$SVC -f apps/claw-$SVC/Dockerfile .
cd /srv/clawai
```

## 6. Start v1.367.4 once

The refused container already holds the right settings. Copy them to a file. The file holds secrets: it is
readable by you only, and you delete it in step 8.

```bash
umask 077
docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' $APP \
  | grep -v '^$\|^PATH=\|^NODE_VERSION=\|^YARN_VERSION=' > /root/$SVC.env
docker run -d --name claw-v7-once --network claw-network --env-file /root/$SVC.env \
  -v /srv/clawai/certs:/certs:ro clawai-v1.367.4/$SVC
docker logs -f claw-v7-once
```

Wait for these lines, then press Ctrl+C:

```text
[entrypoint] prisma migrate deploy...
All migrations have been successfully applied.
[entrypoint] migrations applied
[entrypoint] exec node dist/main.js
```

The old release also runs its seed when `SEED_ON_START=true` (auth, routing, live). Then stop it at once, so the
old code does not keep reading the live queues:

```bash
docker stop claw-v7-once && docker rm claw-v7-once
```

Some services mount more than the certificates. Their app may fail to start in this one-off container. That is
fine when the log already shows `[entrypoint] migrations applied`.

## 7. Check

```bash
docker exec $PG sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "select count(*), count(finished_at), count(rolled_back_at) from _prisma_migrations"'
ls /srv/clawai-v1.367.4/apps/claw-$SVC/prisma/migrations | grep -vc toml
```

Finished (the second number) must equal the number the second command prints.

## 8. Upgrade

```bash
docker start $(docker ps -aq --filter label=claw.service=$SVC)
docker logs -f $APP
```

Expected:

```text
[migrate] database state: prisma-7
[migrate] applied <timestamp>_lists_never_null      (only services with list columns)
[entrypoint] migrations applied
```

Then check health, sign in once, and clean up:

```bash
docker inspect -f '{{.State.Health.Status}}' $APP     # healthy
rm /root/$SVC.env
rm -rf /srv/clawai-v1.367.4
```

Keep the backup until the service has run well for a few days.

## 9. When a migration "never finished"

Starting `v1.367.4` alone does not fix this: Prisma 7 stops with `P3009` (failed migrations found).

1. Read the first failure in the old logs, or run step 6 and read the error. Remove its cause.
2. Mark the failed migration as rolled back with the old release, then repeat step 6:

```bash
docker run --rm --network claw-network --env-file /root/$SVC.env clawai-v1.367.4/$SVC \
  ./node_modules/.bin/prisma migrate resolve --rolled-back <name>
```

A migration that stopped halfway may have left some of its changes behind. Read its SQL in the export and undo
them first. If you are not sure, restore a backup (section 10).

## 10. The way back

1. Old code on the upgraded database works: put the previous images back, as in
   [Going back](runbook-prisma-8-migration.md#going-back), and read the limits there. The old log says
   `No pending migrations to apply.` The one-off container of step 6 does not serve traffic.
2. Restore only when data is damaged. Stop the service first. Restore into a new, empty database: restoring over
   the upgraded one would leave the Prisma 8 records (schema `prisma`) behind.

```bash
docker exec $PG sh -c 'dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
docker exec -i $PG sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --exit-on-error' < /root/$SVC-before.dump
```

If the service connects with its own role rather than `POSTGRES_USER`, give that role its database rights again.

## 11. What was rehearsed (2026-12-31)

On throwaway containers with made-up rows, never on production. Images: `v1.367.4` built from
`git archive`, and this change's `auth-service` and `connector-service`.

| Step                                           | Result                                                                                        |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Old state made by the `v1.367.4` Prisma 7      | auth 71 of 102 migrations, connector 25 of 37                                                 |
| New migration step on it                       | exit 2, 31 and 12 missing, database dump identical before and after                           |
| New image on it                                | refused and exited 1 after 3 s, no retry                                                      |
| `v1.367.4` image once                          | 102 of 102 and 37 of 37 finished, healthy, sign-in worked over HTTPS                          |
| Upgrade                                        | `prisma-7`, signed, `lists_never_null` applied, row counts identical, `NULL` lists now empty  |
| New images                                     | healthy, sign-in 200 for a user made before the upgrade and for the admin, wrong password 401 |
| Way back: `v1.367.4` on the upgraded database  | starts healthy, no pending migrations, sign-in 200                                            |
| New images again                               | healthy, sign-in 200                                                                          |
| Settings copied with `docker inspect` (step 6) | `v1.367.4` connector image migrated and was healthy                                           |
| Backup, drop, create, restore (sections 4, 10) | dump of the restored database identical to the one before                                     |
| Failed migration (section 9)                   | `P3018`, then `P3009`; after the cause was removed and `resolve --rolled-back`, it upgraded   |

Not rehearsed: the commands as written against a compose stack (labels, `claw-network`, `/srv/clawai`), the images of the other services on an old database, a production server, a separate database role
that is not the owner, chat-service replicas, and services that need more mounts than the certificates.
