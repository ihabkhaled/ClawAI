#!/usr/bin/env bash
# Installs (or updates) the ClawAI fail2ban rules from infra/fail2ban on the production host, and the helper that
# applies the security watchdog's blocks (claw-watchdog-blocker.service, ADR-282). Idempotent.
#
#   sudo bash infra/host/install-fail2ban-rules.sh --check                       # test the new rules, show the diff
#   sudo bash infra/host/install-fail2ban-rules.sh --admin-ip "${SSH_CLIENT%% *}"
#
#   --check        changes nothing: builds the new configuration in a temporary copy, tests it, prints what differs
#   --admin-ip IP  the address you are working from. If the new rules ban it, everything is put back.
#
# Order: test in a copy -> back up -> install -> fail2ban-client -t -> reload -> verify. A failure after the first
# file is written puts the old files back and reloads again. The backup stays in /var/backups/claw-fail2ban/<time>/.
# Verified: every jail runs, the web jails read the nginx log FILE (a journal backend never bans anything), and
# ignoreself is still on, so the server cannot ban itself.
# Addresses fail2ban already ignores and the repository does not list are KEPT, in jail.d/zz-claw-keep-ignoreip.local.
# It does not install the log tap or logrotate (already on the host).
# Runbooks: docs/11-runbooks/runbook-production-host-hardening.md, docs/11-runbooks/runbook-watchdog-auto-block.md
set -Eeuo pipefail
umask 022

HOST_SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$(cd "$HOST_SRC/../fail2ban" && pwd)"
ETC=/etc/fail2ban
BACKUP_ROOT=/var/backups/claw-fail2ban
NGINX_LOG=/var/log/claw-nginx/access.log
KEEP_FILE=jail.d/zz-claw-keep-ignoreip.local
JAILS=(sshd claw-nginx-scan claw-nginx-flood claw-nginx-auth claw-nginx-fakebot claw-nginx-crawler-abuse recidive claw-watchdog)
# The claw-watchdog jail reads no log: this file only has to exist, or fail2ban refuses to load the jail.
WATCHDOG_LOG=/var/log/claw-watchdog-blocker.log
WATCHDOG_UNIT=claw-watchdog-blocker.service
WATCHDOG_OUTBOX=/var/lib/claw-watchdog-blocks
WATCHDOG_STATUS_DIR=/var/lib/claw-watchdog-host

say() { printf 'install-fail2ban-rules: %s\n' "$*"; }
fail() { printf 'install-fail2ban-rules: ERROR: %s\n' "$*" >&2; exit 1; }

CHECK=0 ADMIN_IP=""
while [ $# -gt 0 ]; do
  case "$1" in
    --check) CHECK=1; shift ;;
    --admin-ip) ADMIN_IP="${2-}"; shift 2 ;;
    *) fail "unknown argument: $1" ;;
  esac
done
[[ -z "$ADMIN_IP" || "$ADMIN_IP" =~ ^[0-9A-Fa-f.:]+$ ]] || fail "--admin-ip must be one IP address"

[ "$(id -u)" -eq 0 ] || fail "run as root (sudo)"
for tool in fail2ban-client fail2ban-regex python3 tar cmp diff; do
  command -v "$tool" >/dev/null || fail "required tool not found: $tool"
done
fail2ban-client ping >/dev/null 2>&1 || fail "fail2ban is not running (systemctl status fail2ban); nothing was changed"
[ -f "$NGINX_LOG" ] || fail "no $NGINX_LOG: install claw-nginx-logtap.service first (infra/fail2ban/); nothing was changed"

FILES=()
for file in "$SRC"/filter.d/claw-nginx-*.conf; do FILES+=("filter.d/$(basename "$file")"); done
FILES+=(filter.d/claw-recidive.conf jail.d/claw-nginx.local jail.d/claw-recidive.local jail.d/claw-sshd.local fail2ban.d/claw.local)
FILES+=(filter.d/claw-watchdog.conf jail.d/claw-watchdog.local)
for file in "${FILES[@]}"; do [ -f "$SRC/$file" ] || fail "missing $SRC/$file"; done
for file in claw-watchdog-blocker.py "$WATCHDOG_UNIT"; do [ -f "$HOST_SRC/$file" ] || fail "missing $HOST_SRC/$file"; done

WORK="$(mktemp -d)"
STAGE="$WORK/etc"
BACKUP=""
CHANGED=()
INSTALLING=0

# --------------------------------------------------------------------------- reading the running server

running_jails() { fail2ban-client status | sed -n 's/.*Jail list:[[:space:]]*//p' | tr ',' ' '; }

banned_by() { # $1 = address; prints the jails that currently ban it
  local jail
  for jail in $(running_jails); do
    fail2ban-client get "$jail" banip 2>/dev/null | tr ' ' '\n' | grep -qxF -- "$1" && echo "$jail"
  done
  return 0
}

# Addresses ignored now that the repository's list does not have. 127.0.0.1/8 and 127.0.0.0/8 are the same.
extra_ignores() {
  local jail base
  base="$(sed -n 's/^ignoreip *= *//p' "$SRC/jail.d/claw-nginx.local")"
  for jail in $(running_jails); do
    fail2ban-client get "$jail" ignoreip 2>/dev/null | sed -n 's/^[|`]- //p'
  done | python3 -I -c '
import ipaddress, sys

def norm(text):
    try:
        return str(ipaddress.ip_network(text, strict=False))
    except ValueError:
        return text

base = {norm(item) for item in sys.argv[1].split()}
print(" ".join(sorted({norm(item) for item in sys.stdin.read().split()} - base)))
' "$base"
}

# --------------------------------------------------------------------------- the watchdog's blocker (ADR-282)

# The root helper that turns the watchdog's block list into bans in the claw-watchdog jail.
install_blocker() {
  if [ ! -d /run/systemd/system ]; then
    say "WARNING: no systemd here, so $WATCHDOG_UNIT was not installed and the watchdog cannot block anything"
    return 0
  fi
  # The watchdog container (uid 1001) writes its block list here; the helper only reads it.
  install -d -m 0755 -o 1001 -g 1001 "$WATCHDOG_OUTBOX"
  install -d -m 0755 -o root -g root "$WATCHDOG_STATUS_DIR"
  install -m 0644 "$HOST_SRC/$WATCHDOG_UNIT" "/etc/systemd/system/$WATCHDOG_UNIT"
  systemctl daemon-reload
  systemctl enable "$WATCHDOG_UNIT" >/dev/null 2>&1
  # Restarted every run: the unit runs the script from the checkout, so this loads what a deploy changed.
  systemctl restart "$WATCHDOG_UNIT"
  sleep 7
  systemctl is-active --quiet "$WATCHDOG_UNIT" ||
    fail "$WATCHDOG_UNIT is not running (journalctl -u $WATCHDOG_UNIT); the fail2ban rules are installed"
  python3 -I -c 'import json, sys, time
status = json.load(open(sys.argv[1]))
if status["errors"] or not status["jailAvailable"]:
    sys.exit("the blocker reports: %s" % status["errors"])' "$WATCHDOG_STATUS_DIR/blocker.json" ||
    fail "$WATCHDOG_UNIT runs but cannot apply blocks; the fail2ban rules are installed"
  say "$WATCHDOG_UNIT is running and reports no errors"
}

# --------------------------------------------------------------------------- build and test the new configuration

mkdir -p "$STAGE"
trap 'rm -rf "$WORK"' EXIT
cp -a "$ETC/." "$STAGE/"
for file in "${FILES[@]}"; do
  mkdir -p "$STAGE/$(dirname "$file")"
  sed 's/\r$//' "$SRC/$file" >"$STAGE/$file"
  chmod 0644 "$STAGE/$file"
done

extras="$(extra_ignores)"
if [ -n "$extras" ]; then
  say "keeping addresses that are ignored today and not in the repository: $extras"
  {
    echo "# Written by infra/host/install-fail2ban-rules.sh: ignored before the install, not part of the repository."
    echo "[DEFAULT]"
    echo "ignoreip = $(sed -n 's/^ignoreip *= *//p' "$SRC/jail.d/claw-nginx.local") $extras"
  } >"$STAGE/$KEEP_FILE"
  chmod 0644 "$STAGE/$KEEP_FILE"
  FILES+=("$KEEP_FILE")
fi

# Before the first install the watchdog jail's log does not exist: test the copy with an empty stand-in.
# This override lives only in the copy; it is not in FILES, so it is never installed.
if [ ! -f "$WATCHDOG_LOG" ]; then
  : >"$WORK/watchdog.log"
  printf '[claw-watchdog]\nlogpath = %s\n' "$WORK/watchdog.log" >"$STAGE/jail.d/zzz-claw-stage-only.local"
fi

if ! output="$(fail2ban-client -c "$STAGE" -t 2>&1)"; then
  printf '%s\n' "$output" >&2
  fail "the new configuration does not load; nothing was changed"
fi
# fail2ban-client -t does not compile the expressions: a broken one is only found at reload. fail2ban-regex does.
for file in "${FILES[@]}"; do
  [[ "$file" == filter.d/* ]] || continue
  fail2ban-regex "test line" "$STAGE/$file" >/dev/null 2>&1 ||
    fail "$file has an expression fail2ban cannot use; nothing was changed"
done
say "the new configuration passes fail2ban-client -t and every filter compiles (tested in a temporary copy)"

for file in "${FILES[@]}"; do
  cmp -s "$STAGE/$file" "$ETC/$file" || CHANGED+=("$file")
done

if [ "$CHECK" -eq 1 ]; then
  [ "${#CHANGED[@]}" -gt 0 ] || say "the installed rules are the same as the repository"
  for file in "${CHANGED[@]}"; do
    if [ -f "$ETC/$file" ]; then
      diff -u "$ETC/$file" "$STAGE/$file" || true
    else
      say "NEW file: $ETC/$file"
    fi
  done
  if [ -d /run/systemd/system ] && systemctl is-active --quiet "$WATCHDOG_UNIT"; then
    say "$WATCHDOG_UNIT is running"
  else
    say "$WATCHDOG_UNIT is not running; an install starts it"
  fi
  say "--check: ${#CHANGED[@]} file(s) would change; nothing was changed"
  exit 0
fi

# --------------------------------------------------------------------------- verify the running server

verify() {
  local jail status bad=0
  fail2ban-client ping >/dev/null 2>&1 || { say "FAIL: fail2ban does not answer" >&2; return 1; }
  for jail in "${JAILS[@]}"; do
    if ! status="$(fail2ban-client status "$jail" 2>&1)"; then
      say "FAIL: jail $jail is not running" >&2
      bad=1
      continue
    fi
    if [[ "$jail" == claw-nginx-* ]] && ! grep -q "File list:.*$NGINX_LOG" <<<"$status"; then
      say "FAIL: jail $jail does not read $NGINX_LOG, so it would never ban" >&2
      bad=1
    fi
    if [ "$(fail2ban-client get "$jail" ignoreself 2>/dev/null)" != True ]; then
      say "FAIL: ignoreself is off for jail $jail: the server could ban itself. Remove the line that sets it," >&2
      say "      then: systemctl restart fail2ban (a reload does not turn it back on)" >&2
      bad=1
    fi
  done
  return "$bad"
}

if [ "${#CHANGED[@]}" -eq 0 ]; then
  verify || fail "the rules are already installed but the running server does not match them (see above)"
  say "the fail2ban rules are already up to date"
  install_blocker
  exit 0
fi

# --------------------------------------------------------------------------- back up, install, reload, or put back

reload_server() {
  local output
  output="$(fail2ban-client reload 2>&1)" && [[ "$output" == *OK* ]] && return 0
  printf '%s\n' "$output" >&2
  return 1
}

roll_back() {
  local file
  say "putting the previous files back" >&2
  for file in "${CHANGED[@]}"; do
    if [ -f "$BACKUP/files/$file" ]; then
      cp -p "$BACKUP/files/$file" "$ETC/$file"
    else
      rm -f "$ETC/$file"
    fi
  done
  if ! reload_server; then
    say "reload failed; restarting fail2ban" >&2
    systemctl restart fail2ban || true
    sleep 5
  fi
  if fail2ban-client ping >/dev/null 2>&1; then
    say "rolled back; fail2ban is running with the previous rules" >&2
  else
    say "fail2ban IS NOT RUNNING. Restore by hand: tar -C $ETC -xzf $BACKUP/etc-fail2ban.tar.gz && systemctl restart fail2ban" >&2
  fi
}

on_exit() {
  local code=$?
  if [ "$INSTALLING" -eq 1 ]; then
    INSTALLING=0
    roll_back
    [ "$code" -ne 0 ] || code=1
  fi
  rm -rf "$WORK"
  exit "$code"
}
trap on_exit EXIT
trap 'exit 130' INT TERM HUP

BACKUP="$BACKUP_ROOT/$(date -u +%Y%m%dT%H%M%SZ)-$$"
install -d -m 0700 "$BACKUP_ROOT" "$BACKUP" "$BACKUP/files"
tar -C "$ETC" -czf "$BACKUP/etc-fail2ban.tar.gz" .
for file in "${CHANGED[@]}"; do
  if [ -f "$ETC/$file" ]; then
    mkdir -p "$BACKUP/files/$(dirname "$file")"
    cp -p "$ETC/$file" "$BACKUP/files/$file"
  fi
done
say "backed up $ETC to $BACKUP"

banned_before=""
[ -z "$ADMIN_IP" ] || banned_before="$(banned_by "$ADMIN_IP")"

INSTALLING=1
[ -f "$WATCHDOG_LOG" ] || install -m 0640 /dev/null "$WATCHDOG_LOG"
for file in "${CHANGED[@]}"; do
  install -D -m 0644 "$STAGE/$file" "$ETC/$file"
  say "installed $file"
done
fail2ban-client -t >/dev/null || fail "fail2ban-client -t failed on the installed files"
reload_server || fail "fail2ban did not reload"
verify || fail "the reloaded server failed verification"

if [ -n "$ADMIN_IP" ]; then
  # The jails read the log in the background after a reload.
  sleep 10
  newly="$(comm -13 <(sort <<<"$banned_before") <(banned_by "$ADMIN_IP" | sort))"
  if [ -n "$newly" ]; then
    INSTALLING=0
    roll_back
    for jail in $newly; do fail2ban-client set "$jail" unbanip "$ADMIN_IP" >/dev/null 2>&1 || true; done
    fail "the new rules banned your own address $ADMIN_IP (jail: $(tr '\n' ' ' <<<"$newly")). It is unbanned again."
  fi
  [ -z "$banned_before" ] || say "WARNING: $ADMIN_IP was already banned before this install, by: $(tr '\n' ' ' <<<"$banned_before")"
fi

INSTALLING=0
say "OK: ${#CHANGED[@]} file(s) installed, ${#JAILS[@]} jails running, ignoreself on. Backup: $BACKUP"
say "unban an address: sudo fail2ban-client unban <ip>"
install_blocker
