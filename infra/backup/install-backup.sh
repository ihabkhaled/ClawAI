#!/usr/bin/env bash
# Installs (or updates) the backup on the production host. Idempotent: run it again at any time. Backups are streamed
# to Google Drive; none is kept on this server.
#
#   sudo bash infra/backup/install-backup.sh --age-recipient age1... --rclone-config /root/claw-drive.conf
#   sudo bash infra/backup/install-backup.sh                 # update tools and units, keep the configuration
#   sudo bash infra/backup/install-backup.sh --check         # verify an installation, change nothing
#
#   --age-recipient KEY    the age PUBLIC key (age1...). The private key stays on the owner's PC.
#   --rclone-config FILE   rclone config with the Google Drive remote "gdrive" (made on the owner's PC).
#                          It is copied to /etc/claw-backup/rclone.conf (0600) and FILE is deleted.
#   --remote SPEC          where to upload (default gdrive:ClawAI-Backups)
#   --skip-first-run       do not run a backup now
# The units run the scripts straight from /srv/clawai, so a deploy updates them.
# Runbook: docs/11-runbooks/runbook-backups.md
set -euo pipefail

REPO="${CLAW_REPO:-/srv/clawai}"
CONF_DIR=/etc/claw-backup
STATE_DIR=/var/lib/claw-backup
RCLONE_DIR=/opt/claw-backup/bin
UNITS=(claw-backup.service claw-backup.timer claw-backup-check.service claw-backup-check.timer)

# Pinned. To upgrade: change the version and both checksums from https://downloads.rclone.org/v<version>/SHA256SUMS
RCLONE_VERSION=1.76.1
RCLONE_SHA256_AMD64=76e009a1d5d9325eeec3f9e0f6140c48f7b06a8cc66cec4d8ce8f1024ffa6c31
RCLONE_SHA256_ARM64=3eef4b7ed3f71f9d8c37ab63939caafb35f61441819bb91c53b4ce5c1181c698

say() { printf 'install-backup: %s\n' "$*"; }
fail() { printf 'install-backup: ERROR: %s\n' "$*" >&2; exit 1; }

verify() {
  local bad=0 timer
  for timer in claw-backup.timer claw-backup-check.timer; do
    systemctl is-active --quiet "$timer" || { echo "FAIL: $timer is not active" >&2; bad=1; }
  done
  if [ -f "$STATE_DIR/status.json" ]; then cat "$STATE_DIR/status.json"; else echo "FAIL: no backup has run yet" >&2; bad=1; fi
  bash "$REPO/scripts/backup/claw-backup-check.sh" || bad=1
  [ "$bad" -eq 0 ] && say "OK"
  return "$bad"
}

RECIPIENT="" RCLONE_CONFIG_SOURCE="" REMOTE="" FIRST_RUN=1 CHECK=0
while [ $# -gt 0 ]; do
  case "$1" in
    --age-recipient) RECIPIENT="${2:?}"; shift 2 ;;
    --rclone-config) RCLONE_CONFIG_SOURCE="${2:?}"; shift 2 ;;
    --remote) REMOTE="${2:?}"; shift 2 ;;
    --skip-first-run) FIRST_RUN=0; shift ;;
    --check) CHECK=1; shift ;;
    *) fail "unknown argument: $1" ;;
  esac
done

if [ "$CHECK" -eq 1 ]; then verify; exit $?; fi

[ "$(id -u)" -eq 0 ] || fail "run as root (sudo)"
[ -f "$REPO/scripts/backup/claw-backup.sh" ] || fail "no backup scripts under $REPO (deploy the code first, or set CLAW_REPO)"
command -v docker >/dev/null || fail "docker not found"
command -v systemctl >/dev/null || fail "systemd not found"

# Check the inputs before changing anything.
if [ -n "$RECIPIENT" ]; then
  [[ "$RECIPIENT" =~ ^age1[0-9a-z]{58}$ ]] || fail "--age-recipient must be an age PUBLIC key (age1 followed by 58 characters)"
elif [ ! -s "$CONF_DIR/recipient.txt" ]; then
  fail "first install needs --age-recipient age1..."
fi
if [ -n "$RCLONE_CONFIG_SOURCE" ]; then
  [ -s "$RCLONE_CONFIG_SOURCE" ] || fail "no file at $RCLONE_CONFIG_SOURCE"
elif [ ! -s "$CONF_DIR/rclone.conf" ]; then
  fail "first install needs --rclone-config FILE (see docs/11-runbooks/runbook-backups.md, 'Google Drive access')"
fi

missing=()
for tool in age zstd unzip curl flock; do
  command -v "$tool" >/dev/null || missing+=("$([ "$tool" = flock ] && echo util-linux || echo "$tool")")
done
if [ "${#missing[@]}" -gt 0 ]; then
  say "installing packages: ${missing[*]}"
  DEBIAN_FRONTEND=noninteractive apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${missing[@]}"
fi

install_rclone() {
  if [ -x "$RCLONE_DIR/rclone" ] && "$RCLONE_DIR/rclone" version 2>/dev/null | head -n 1 | grep -qx "rclone v$RCLONE_VERSION"; then
    say "rclone $RCLONE_VERSION already installed"
    return
  fi
  local arch sha tmp zip
  case "$(uname -m)" in
    x86_64) arch=amd64 sha=$RCLONE_SHA256_AMD64 ;;
    aarch64) arch=arm64 sha=$RCLONE_SHA256_ARM64 ;;
    *) fail "unsupported CPU: $(uname -m)" ;;
  esac
  tmp="$(mktemp -d)"
  zip="rclone-v$RCLONE_VERSION-linux-$arch.zip"
  say "downloading $zip"
  curl -fsSL --proto '=https' --retry 3 -o "$tmp/$zip" "https://downloads.rclone.org/v$RCLONE_VERSION/$zip"
  echo "$sha  $tmp/$zip" | sha256sum -c - >/dev/null || { rm -rf "$tmp"; fail "rclone checksum mismatch; nothing installed"; }
  unzip -q "$tmp/$zip" -d "$tmp"
  install -d -m 0755 "$RCLONE_DIR"
  install -m 0755 "$tmp/rclone-v$RCLONE_VERSION-linux-$arch/rclone" "$RCLONE_DIR/rclone"
  rm -rf "$tmp"
  say "installed rclone $RCLONE_VERSION (checksum verified)"
}
install_rclone

install -d -m 0700 -o root -g root "$CONF_DIR"
# 0755: status.json and last-success hold no secrets and may be read by an operator. Nothing else is stored: every
# backup goes straight to Google Drive.
install -d -m 0755 -o root -g root "$STATE_DIR"

if [ -n "$RECIPIENT" ]; then
  printf '%s\n' "$RECIPIENT" >"$CONF_DIR/recipient.txt"
  chmod 0644 "$CONF_DIR/recipient.txt"
  say "saved the age public key"
fi

if [ -n "$RCLONE_CONFIG_SOURCE" ]; then
  install -m 0600 -o root -g root "$RCLONE_CONFIG_SOURCE" "$CONF_DIR/rclone.conf"
  # A copy made on Windows has CRLF line endings.
  sed -i 's/\r$//' "$CONF_DIR/rclone.conf"
  if [ "$(realpath "$RCLONE_CONFIG_SOURCE")" != "$CONF_DIR/rclone.conf" ]; then
    shred -u "$RCLONE_CONFIG_SOURCE" 2>/dev/null || rm -f "$RCLONE_CONFIG_SOURCE"
  fi
  say "saved the rclone config (the source file was deleted)"
fi

if [ ! -f "$CONF_DIR/backup.env" ]; then
  cat >"$CONF_DIR/backup.env" <<EOF
# ClawAI backup settings. Defaults and meaning: scripts/backup/backup-lib.sh
CLAW_BACKUP_ENV_FILE='$REPO/.env'
EOF
  chmod 0600 "$CONF_DIR/backup.env"
fi
if [ -n "$REMOTE" ]; then
  sed -i '/^CLAW_BACKUP_REMOTE=/d' "$CONF_DIR/backup.env"
  printf "CLAW_BACKUP_REMOTE='%s'\n" "$REMOTE" >>"$CONF_DIR/backup.env"
fi

for unit in "${UNITS[@]}"; do
  sed "s,/srv/clawai,$REPO,g" "$REPO/infra/backup/$unit" >"/etc/systemd/system/$unit"
  chmod 0644 "/etc/systemd/system/$unit"
done
systemctl daemon-reload

# shellcheck source=../../scripts/backup/backup-lib.sh
. "$REPO/scripts/backup/backup-lib.sh"
load_config
# Retention only prunes runs that carry this server's id, so a second or rebuilt server cannot push these out.
host_id >/dev/null || fail "cannot create the host id $CLAW_BACKUP_HOST_ID_FILE"
if grep -Eq '^type *= *drive' "$CLAW_BACKUP_RCLONE_CONF"; then
  grep -Eq '^scope *= *drive\.file' "$CLAW_BACKUP_RCLONE_CONF" ||
    say "WARNING: the Drive scope is not drive.file, so this server can read the whole Google Drive"
  grep -Eq '^client_id *= *.+' "$CLAW_BACKUP_RCLONE_CONF" ||
    say "WARNING: no own client_id. rclone's shared Google client is being retired during 2026; backups will stop"
fi
say "testing access to $CLAW_BACKUP_REMOTE"
rc mkdir "$CLAW_BACKUP_REMOTE" || fail "cannot write to $CLAW_BACKUP_REMOTE (check the Google Drive access)"

if [ "$FIRST_RUN" -eq 1 ]; then
  say "running the first backup now (watch: journalctl -fu claw-backup)"
  if ! systemctl start claw-backup.service; then
    journalctl -u claw-backup.service -n 60 --no-pager >&2 || true
    systemctl enable --now claw-backup.timer claw-backup-check.timer >/dev/null
    fail "the first backup failed (log above). The timers are enabled; fix the cause and run: systemctl start claw-backup.service"
  fi
  systemctl reset-failed claw-backup-check.service 2>/dev/null || true
fi

# The deployer (scripts/deploy-prod.sh) logs in as `deploy` and runs release backups through `sudo -n`: the keys are
# root-only. One narrow rule, nothing else (2026-12-15: without it the pre-release backup failed and a deploy aborted).
if id deploy >/dev/null 2>&1 && [ -d /etc/sudoers.d ]; then
  rule="$(mktemp)"
  printf '%s\n' "deploy ALL=(root) NOPASSWD: /usr/bin/bash $REPO/scripts/backup/claw-backup.sh *" >"$rule"
  if visudo -cf "$rule" >/dev/null; then
    install -m 0440 -o root -g root "$rule" /etc/sudoers.d/claw-backup-deploy
    say "the deploy user may run the backup script (sudoers rule)"
  else
    say "WARNING: sudoers rule for the deploy user was not valid; release backups will fail"
  fi
  rm -f "$rule"
fi

systemctl enable --now claw-backup.timer claw-backup-check.timer >/dev/null
say "timers enabled"
if [ "$FIRST_RUN" -eq 1 ]; then verify; else say "installed; no backup has run yet"; fi
