# Runbook: watchdog host collector

Design and file contract: [watchdog-host-collector](../08-runtime-devops/watchdog-host-collector.md).

## Install or update (on the host, once per change under `infra/host/`)

A deploy updates `/srv/clawai/infra/host/claw-watchdog-collector.py` (the unit runs it from there, like `claw-crawler-ranges`), but the running
service keeps the old code until it restarts, and a deploy does not touch the unit file. So run the installer the first time and after any
change under `infra/host/`:

```bash
cd /srv/clawai && sudo bash infra/host/install-watchdog-collector.sh
```

It checks the script compiles, creates `/var/lib/claw-watchdog-host` (0755 root), installs and enables the unit, restarts it and verifies,
including that the copy of `auth.log` is `640 adm`.
The `claw-security-watchdog` container needs the new read-only mount (`/var/lib/claw-watchdog-host:/host-collector:ro`), so recreate it once:
`docker compose ... up -d claw-security-watchdog` (the deploy does this when the compose file changed).

## Verify

```bash
sudo bash /srv/clawai/infra/host/install-watchdog-collector.sh --check      # service active, files < 120 s old, failed parts
systemctl status claw-watchdog-collector --no-pager
sudo python3 -I /srv/clawai/infra/host/claw-watchdog-collector.py --once --out-dir /tmp/collector-try   # dry run elsewhere
ls -l /var/lib/claw-watchdog-host; python3 -m json.tool /var/lib/claw-watchdog-host/fail2ban.json | head -30
tail -n 5 /var/lib/claw-watchdog-host/fail2ban-events.jsonl                 # fills as fail2ban bans (starts at the END of the log)
docker exec claw-security-watchdog ls -l /host-collector                    # the container sees it
docker exec claw-security-watchdog node -e "fetch('http://127.0.0.1:4100/health/heartbeat').then(r=>r.text()).then(console.log)"   # network and fail2ban not host-collector-missing
```

`--once` writes into `--out-dir` and exits 1 when a part failed. Run the unit test file with
`python3 -I -m unittest discover -s infra/host -p 'test_claw*.py'` from the repository root.

## Symptoms

| Watcher says                    | Meaning                                     | Do                                                                                                                                           |
| ------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `host-collector-missing`        | the file is not in `/host-collector`        | mount missing (recreate the container), or the service never ran: `systemctl status claw-watchdog-collector`                                 |
| `host-collector-stale`          | file older than 120 s                       | the service stopped or a part keeps failing: `journalctl -u claw-watchdog-collector -n 50`, `cat /var/lib/claw-watchdog-host/collector.json` |
| `collector-error.json` exists   | `.docker` config dir is not root-owned 0700 | `sudo ls -ld /var/lib/claw-watchdog-host/.docker`; fix owner/mode or remove the directory, the next cycle recreates it                       |
| log: `input-missing:os-auth`    | no copy of the sign-in log                  | the service runs old code (re-run the installer) or the host has no `/var/log/auth.log` (`--auth-log` names another file)                    |
| log: `input-unreadable:os-auth` | the copy is not readable by group `adm`     | `sudo ls -l /var/lib/claw-watchdog-host/auth.log` must be `root adm 640`; re-run the installer (unit needs `SupplementaryGroups=adm`)        |

## Roll back

`sudo systemctl disable --now claw-watchdog-collector` (nothing else changes on the host; the watchers go idle `host-collector-missing`).

## fail2ban filter changes

A deploy does not install the filters. After a change under `infra/fail2ban/`, install and reload them on the host:
[setup runbook, step 9](runbook-security-watchdog-setup.md#9-after-a-deploy-that-changes-nginx-or-the-fail2ban-filters).

## fail2ban notes found while wiring this (infra/fail2ban, not changed)

- Bans are logged at NOTICE by `fail2ban.actions` (`[jail] Ban <ip>` / `Unban <ip>`), failures at INFO (`Found`): the collector reads both.
- `ignoreip = 127.0.0.1/8 ::1 172.16.0.0/12` (jail.d/claw-nginx.local `[DEFAULT]`, inherited by sshd): docker's default bridge ranges are covered,
  but not the server's own public address, the owner's address, or docker networks on 10.x / 192.168.x. Add them if the stack ever uses them.
- sshd uses the default (multiport, `ssh`) ban action: an SSH daemon on another port (2224 listens on 0.0.0.0 in production) is not
  covered by that ban. Find what 2224 is.
- Bantimes are long (7d scan, 24h fakebot/sshd) with increment; `dbpurgeage = 35d` keeps repeat-offender history, fine.
