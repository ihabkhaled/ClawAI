# Runbook: an attack was served

What this is for: what to do when an attack request got content back from the server (`attack-served`, `probe-succeeded`, or any
served request that turned out to return data). Contain it, find what left, rotate what it exposed, prove it is closed.
Who reads it: the operator with SSH access to the production server.

Not sure it was really served? Start with the [alert triage runbook](runbook-watchdog-alert-triage.md).

## First: read the result on the badge

Since 2026-12-28 every attack badge starts with a result. Do this before anything else.

| Result               | What it means                                                                                                                                                         | What to do                                                                                                                                                                          |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Attack succeeded** | A success kind fired (`attack-served`, `probe-succeeded`, `credential-attack-succeeded`, `secret-leaked`, ...). The server answered, and the kind says it got through | Treat it as a real incident: work through this runbook from step 1                                                                                                                  |
| **Attack failed**    | No content was returned (refused at the edge, rate limited, refused, not found, redirected)                                                                           | Nothing leaked. Check the path is still refused (step 5, item 2 only if the same hole may exist) and acknowledge the alert. If the same address keeps coming back, it is a campaign |
| **Cannot prove**     | Content was returned (`served`, shown as "Answered with content"), the server answered with an error, or the answer is `unknown`                                      | Assume the worst until you know: this runbook applies. Step 3 decides whether anything real was returned; if you cannot prove it, assume the real file was returned                 |

`Cannot prove` is not `low risk`. A search box that answers `200` for attack text gives `Cannot prove` too, so confirm with
step 3 rather than skipping it. Why the three results exist:
[ADR-278](../13-adr/adr-278-watchdog-attack-outcome-and-grouping.md) and the
[2026-12-28 change](../changes/2026-12-28-watchdog-attack-result.md).

All commands run on the production host, in `/srv/clawai` (not the old `~/ClawAI` clone). Docker needs `sudo`.
`192.0.2.7` and `<path>` stand for the real address and path from your alert. Never paste a secret into a ticket, a chat or
this repository.

```bash
cd /srv/clawai
C="sudo docker compose --env-file .env -p claw -f docker/docker-compose.prod.databases.yml -f docker/docker-compose.prod.services.yml"
```

## 1. Save the evidence first

The nginx log is kept for 14 days. Copy it before you change anything.

```bash
D=~/incident-$(date -u +%Y%m%dT%H%M%SZ); mkdir -m 700 "$D"
sudo zgrep -h '^192\.0\.2\.7 ' /var/log/claw-nginx/access.log* > "$D/requests.log"
sudo grep -F '192.0.2.7' /var/log/fail2ban.log > "$D/fail2ban.log"
```

Also export the alert and its events from the dashboard (Export JSON).

## 2. Contain

**Block the address.**

```bash
sudo fail2ban-client set claw-nginx-scan banip 192.0.2.7
sudo iptables -S DOCKER-USER | grep -F '192.0.2.7'      # the ban is in place
```

A ban stops one address. If the path still answers, anyone else can fetch it. Close the path too:

- **Best:** fix it in the repository (the route, or the `$claw_scanner_probe` rule in `infra/nginx/nginx.conf` and
  `nginx.distributed.conf.template`) and deploy. A push to `main` deploys production. After an nginx change, check that nginx
  really sees the new file: [stale nginx config](runbook-nginx-stale-config.md).
- **If the fix will take too long:** stop the service that serves the file. That feature goes down.

  ```bash
  sudo docker stop claw-<service>        # claw-frontend serves everything outside /api/
  sudo docker start claw-<service>       # after the fix
  ```

  A deploy can start the container again, so do not rely on the stop for long.

Leave `claw-security-watchdog` and the databases running.

## 3. Find out what was returned

1. Read every request from the address, not only the one in the alert:

   ```bash
   grep -E '" 2[0-9]{2} ' "$D/requests.log"          # everything that got content
   ```

2. Look for other addresses that fetched the same path:

   ```bash
   sudo zgrep -hF '<path>' /var/log/claw-nginx/access.log*
   ```

3. Compare the bytes sent with the size of the file, and with the size of the site's normal page. A normal page returned for an
   unknown address is not a leak.
4. Repeat the request against a **local** copy of the same release, never against production:

   ```bash
   curl -sk --path-as-is -o body.txt -w '%{http_code} %{size_download}\n' 'https://claw.local/<path>'
   ```

5. Find the service that answered (`infra/nginx/locations.conf`) and read its log around that time:
   `sudo docker logs --since 24h claw-<service>`.

If you cannot prove what was returned, assume the real file was returned.

## 4. Rotate, according to the file

If one file could be read this way, ask what else the same hole could read. Rotate for the worst case it allows.

| What was returned                                | What it exposes                                                                                    | Rotate                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `.env` or any `.env*` copy                       | Every secret of the platform                                                                       | All of 4a to 4e                                                              |
| `/proc/self/environ` of an app or the frontend   | Those containers load the whole `.env`, so the same as above                                       | All of 4a to 4e                                                              |
| `/proc/self/environ` of `claw-security-watchdog` | `JWT_SECRET`, `INTER_SERVICE_AUTH_TOKEN`, its database addresses with passwords, the SMTP password | 4a, the SMTP password, 4c                                                    |
| `/etc/passwd`                                    | Account names inside the container, no passwords. It does prove that files can be read             | Nothing for this file. Check what else was requested; if in doubt, 4a to 4e  |
| `/etc/shadow`                                    | Password hashes of that system. It also means the reader had root                                  | Treat the server as taken over: all of 4, and rebuild the host               |
| `/certs/*.key`                                   | The private key of the traffic between our services                                                | 4f                                                                           |
| `/etc/letsencrypt/...` private key (nginx only)  | The private key of the public website                                                              | 4g                                                                           |
| `.git/`                                          | Source code, history and anything ever committed or kept in the git configuration                  | Any token found there                                                        |
| A database dump or backup (`.sql`, `.bak`)       | The data in it, including user data                                                                | 4c, and every key stored in that data. Tell the owner: users may be affected |
| An SSH private key                               | Login to wherever that key is accepted                                                             | Remove its public half from every `authorized_keys` and make a new key       |

Do them in this order. Before editing `.env`, keep a copy with the same owner and mode:

```bash
sudo cp -p .env .env.bak-$(date -u +%Y%m%dT%H%M%SZ)
```

### 4a. Signing secrets (first: they let an attacker pose as an admin or a service)

`JWT_SECRET` and `INTER_SERVICE_AUTH_TOKEN`. Make each new value with `openssl rand -hex 32`, put it in `.env` with
`sudoedit .env`, then recreate every app container. A restart is not enough: a container reads `.env` only when it is created.

```bash
$C up -d --no-build --no-deps --force-recreate $($C config --services | grep -E -- '(-service|^security-watchdog|^frontend|^highlight-worker|^highlight-db-relay)$')
sudo docker restart claw-nginx
sudo docker ps --format '{{.Names}} {{.Status}}'        # all healthy
```

Everyone has to sign in again. To also end stored sessions, use `/admin/security/sessions` (super administrator).

### 4b. Keys that spend money or send mail

Revoke them at the provider first, then set the new ones:

- AI provider keys (the Connectors admin page);
- payment keys (PayPal, Paymob);
- SMTP password;
- OAuth client secrets, webhook secrets, `GITHUB_DEPLOY_TOKEN` and any other `*_TOKEN`, `*_SECRET` or `*_API_KEY` in `.env`.

Recreate the containers as in 4a after editing `.env`.

### 4c. Database, Redis and RabbitMQ passwords

```bash
sudo bash scripts/rotate-db-passwords.sh --env .env --dry-run     # look first
sudo bash scripts/rotate-db-passwords.sh --env .env --yes
```

It takes a few minutes of restarts. Details:
[host hardening, section 4](runbook-production-host-hardening.md#4-data-store-passwords-every-store-its-own-rotated-in-one-window).
The watchdog's own database and its read-only identities are not in that script:
[watchdog setup](runbook-security-watchdog-setup.md), [database monitor](runbook-watchdog-database-monitor.md).

### 4d. Encryption keys: do not just replace them

`ENCRYPTION_KEY`, `PLUGIN_ENCRYPTION_KEY` and `PAYMENT_TOKEN_ENCRYPTION_KEY` encrypt stored credentials. A new value makes
every stored one unreadable. First revoke the credentials they protect at their providers. Changing the key itself needs the
data re-encrypted, and there is no command for it:
[secrets management](../08-runtime-devops/secrets-management.md#key-rotation). Ask the owner.

### 4e. Admin passwords

Change every administrator's password in the app.

### 4f. Internal TLS key

This needs a maintenance window: nginx and every service must restart together. Follow
[add a service to production, step 3](add-a-service-to-production.md#3-the-tls-name), then confirm the certificate is new:
`openssl x509 -in certs/claw.crt -noout -fingerprint -sha256 -startdate`.

### 4g. Public TLS key

Revoke the certificate, issue a new one and restart nginx. See [TLS setup](../08-runtime-devops/tls-setup.md#public-tls-on-a-real-domain).

```bash
sudo certbot certificates                                           # find the name
sudo certbot revoke --cert-name <name> --reason keycompromise
bash scripts/install-letsencrypt.sh --verify-renewal
sudo docker restart claw-nginx
```

## 5. Confirm it is closed

Do all of these. One green check is not enough.

1. On a local copy of the fixed release, the same request no longer returns the file.
2. On production, one request for the same path shows a refusal. Ask the owner before you send it, and send it from an address
   you can afford to see banned (a probe path gets the sender banned).
3. The log shows no new `2xx` for that path: `sudo zgrep -hF '<path>' /var/log/claw-nginx/access.log`.
4. The old secrets no longer work, and every container is healthy.
5. The watchdog is still watching: all watchers on `/admin/security/watchdog` report.
6. Acknowledge the alert only now.

## 6. Write it down

Put a short report in `docs/security/`, like
[the 2026-11-27 report](../security/incident-2026-11-27-open-ports-and-signup-farm.md). No real addresses and no secret values
in the repository; keep those with the evidence folder from step 1.

- When it started, when the alert arrived, when it was contained.
- The path requested, the status and the bytes returned.
- What was in the response, and how you know.
- Which secrets were rotated, which were not, and why.
- The root cause and the fix (commit).
- Whether user data was exposed. The owner decides who must be told.
- The test or rule added so it cannot come back.
