# Runbook: turn incident-service on or off in production

`incident-service` (port 4024) is **off** in production until someone does this. While it is off, deploys ignore it and need
nothing. Background: [service guide](../04-backend/service-guide-incident.md) and
[add-a-service-to-production](add-a-service-to-production.md), whose steps 1 to 3 this repeats for one service.

## Turn it on

Do the steps in this order. **The switch comes last**: once it is `true`, the preflight stops every deploy until the password,
the database and the certificate are right. All commands run in `/srv/clawai`, after a release that contains the service.

1. Add the missing values (names are printed, never values; nothing existing is changed):

   ```bash
   sudo bash scripts/ensure-prod-env.sh --env .env --services incident-service
   ```

   It appends `PG_INCIDENT_PASSWORD`, `INCIDENT_DATABASE_URL` and `INCIDENT_SERVICE_URL`.

2. Start its database once, and wait for `healthy`:

   ```bash
   docker compose --env-file .env -p claw -f docker/docker-compose.prod.databases.yml --profile incident up -d pg-incident
   docker inspect --format '{{.State.Health.Status}}' claw-pg-incident
   ```

3. Check that the certificate names the service. No output means it must be re-issued: step 3 of
   [add-a-service-to-production](add-a-service-to-production.md), which has a way without a maintenance window.

   ```bash
   openssl x509 -in certs/claw.crt -noout -ext subjectAltName | tr ',' '\n' | grep incident-service
   ```

4. Set the switch in `.env`: exactly one line `CLAW_INCIDENT_SERVICE=true`.

5. Deploy. Running the production deploy workflow again for the current commit is enough: the deployer sees the service
   switched on with no healthy container (absent, or left by a failed first start), and plans it and health-service (which reads the same switch).

## Check

```bash
docker ps --filter name=claw-incident-service --format '{{.Status}}'                          # healthy
curl -sk -o /dev/null -w '%{http_code}\n' https://127.0.0.1/api/v1/incidents/mine             # 401, not 404 or 502
```

The intake still refuses everything: its kill switches in the database are off. The switches have no screen; an admin
changes them with `PUT /api/v1/incidents/admin/config` ([runbook-self-healing](runbook-self-healing.md) has the shell
functions). `ingest`, `uploads` and `key_registration` must be ON for a first report to be taken, `grouping` for it to
join an incident.

## Turn it off

There are two ways, and they are not the same. **A stopped service keeps personal data past its limit**: the retention sweep
and the account-erasure consumer run inside the process. Events live 30 days (`incident.eventRetentionDays`) and a deleted account is erased from this
service only when auth's `user.deleted` message arrives (auth sends it at 0, 1 h and 24 h, then stops). So an account deleted
early in a stop longer than about 48 hours is never erased here, and every expired event stays on disk.

### A. Normal "off": leave the service up, close the intake (use this)

1. With `PUT /api/v1/incidents/admin/config` set the switches `ingest`, `uploads` and `key_registration` to `OFF`. The
   service refuses every report (403 `INCIDENT_DISABLED` for a known device), and the sweep and the erasure consumer keep
   running, so retention and erasure stay true.
2. Leave `CLAW_INCIDENT_SERVICE=true`, so health-service keeps probing it and the status page stays honest.

### B. Full removal: stop it and drop its data

Do this only when the service is gone for good. The rows go with the database, so nothing is left to expire or to erase.

1. Set `CLAW_INCIDENT_SERVICE=false` in `.env`.
2. Stop the service and its database, then delete the container and the volume (this deletes every row):

   ```bash
   docker stop claw-incident-service claw-pg-incident
   docker rm claw-incident-service claw-pg-incident
   docker volume ls | grep pg-incident-data     # copy the exact name, then: docker volume rm <name>
   ```

   The deployer never removes a container or a volume by itself.

3. Recreate health-service, or it reports the stopped service as down:

   ```bash
   docker compose --env-file .env -p claw -f docker/docker-compose.prod.databases.yml \
     -f docker/docker-compose.prod.services.yml up -d --no-deps --no-build health-service
   ```

Never do B and then bring the service back expecting the old rows: a later "on" starts from an empty database.

## When it fails

| What you see                                                        | Cause and fix                                                                                  |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Deploy stops with `MISSING PG_INCIDENT_PASSWORD (incident-service)` | The switch is on but step 1 was skipped. Run step 1, or set the switch to `false`              |
| `needs its database container claw-pg-incident`                     | Step 2                                                                                         |
| `does not list incident-service as a subject alternative name`      | Step 3                                                                                         |
| `claw-pg-incident` exits: "superuser password is not specified"     | It was started before step 1. Run step 1, then step 2 again                                    |
| `/api/v1/incidents` is 502                                          | Switched off, not healthy, or not in the certificate                                           |
| `/api/v1/incidents` is a 404 HTML page                              | nginx serves an old configuration: [runbook-nginx-stale-config](runbook-nginx-stale-config.md) |
| `INVALID INCIDENT_DATABASE_URL`                                     | It carries another password than `PG_INCIDENT_PASSWORD`. Fix the line by hand                  |
