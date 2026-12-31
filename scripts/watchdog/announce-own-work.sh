#!/usr/bin/env bash
# announce-own-work.sh <scope[,scope]> <minutes>
#
# Run on the server by the deployment and the backup. Signs a one-time "deploy" pass with the key on
# this machine and hands it to the security watchdog (ADR-336), so their alerts are labelled ours.
# Scopes: database, container, server. Nothing is hidden. Best effort: it ALWAYS exits 0, and with no
# key it does nothing. The key and the pass are never printed.
set -uo pipefail

SUBMIT_TIMEOUT_SECONDS=30 # invariant(wire): one small local call; a deployment never waits longer

note() { printf 'own-work pass: %s\n' "$*" >&2; }
skip() {
  note "$*; this work will be alerted as usual"
  exit 0
}

scopes="${1:-}"
minutes="${2:-}"
[[ "$scopes" =~ ^(database|container|server)(,(database|container|server))*$ ]] || skip "bad scopes"
[[ "$minutes" =~ ^[0-9]{1,3}$ ]] && [ "$minutes" -ge 1 ] && [ "$minutes" -le 120 ] || skip "minutes must be 1 to 120"

key="${CLAW_OWN_PASS_KEY:-/etc/claw/own-pass-deploy.key}"
[ -r "$key" ] || skip "no readable key on this machine"
command -v openssl >/dev/null 2>&1 || skip "openssl is missing"
command -v docker >/dev/null 2>&1 || skip "docker is missing"

b64url() { base64 | tr -d '\r\n=' | tr '+/' '-_'; }

body_file="$(mktemp)" || skip "no temporary file"
trap 'rm -f "$body_file"' EXIT

nonce="$(openssl rand 18 | b64url)"
[ "${#nonce}" -ge 24 ] || skip "no random nonce"
issued="$(($(date +%s) * 1000))"
expires="$((issued + minutes * 60000))"
printf '{"v":1,"actor":"deploy","scopes":["%s"],"issuedAt":%s,"expiresAt":%s,"nonce":"%s"}' \
  "${scopes//,/\",\"}" "$issued" "$expires" "$nonce" | b64url >"$body_file"

# Ed25519 signs the whole input at once, so openssl needs a file, not a pipe.
signature="$(openssl pkeyutl -sign -inkey "$key" -rawin -in "$body_file" 2>/dev/null | b64url)"
[ -n "$signature" ] || skip "signing failed (OpenSSL 3 and an Ed25519 key are needed)"

container="$(docker ps -q --filter label=com.docker.compose.project=claw \
  --filter label=com.docker.compose.service=security-watchdog 2>/dev/null | head -n 1)"
[ -n "$container" ] || skip "the watchdog is not running"

# The pass goes in on stdin, never on a command line that other users could list.
answer="$(printf '%s.%s\n' "$(cat "$body_file")" "$signature" |
  timeout "$SUBMIT_TIMEOUT_SECONDS" docker exec -i "$container" node dist/own-pass/host-submit-cli.js 2>/dev/null |
  grep -E '^(accepted|refused [a-z-]{1,40})$' | tail -n 1)"
[ "$answer" = accepted ] || skip "not accepted (${answer:-no answer})"
note "accepted for $scopes, $minutes minutes"
