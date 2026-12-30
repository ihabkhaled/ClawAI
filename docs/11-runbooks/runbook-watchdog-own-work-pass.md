# Runbook: tell the watchdog "this is our own work"

A signed pass makes the watchdog name your work on its alerts instead of emailing or blocking. It hides nothing.
Why it works this way: [ADR-332](../13-adr/adr-332-our-own-work-is-named-by-a-signed-short-lived-pass.md).

**Never commit, paste, print or send a private key** (`own-pass-*.key`). Only the public key leaves the machine.
An agent (Claude, ClawAI agent, Codex) never reads a key file and never asks for your admin token.

Run every command on your PC, in PowerShell, from the repository folder. The examples use the actor `owner`; the
others are `claude`, `clawai-agent`, `codex` and `deploy`.

**Listed now** (`public-keys.ts`): `owner`, `claude`, `clawai-agent` and `codex`, made on the owner's PC, and `deploy`,
the server's own key, all valid to 2027-06-26; rotate by 2027-06-12. The server key was made on 2026-12-30, so the
server step below is done. Step 1 is only for a new actor, a new PC or a rotation.

## 1. Make the key (once)

```powershell
node scripts/watchdog/own-pass.mjs keygen owner
```

The private key is saved to `%USERPROFILE%\.clawai\own-pass-owner.key` and is not shown. Windows ignores the
owner-only file mode, so keep that folder out of cloud sync and shared backups. It refuses to overwrite an old key.

## 2. Give the watchdog the public key

The command printed a block starting `-----BEGIN PUBLIC KEY-----`. Add it to
`apps/claw-security-watchdog/src/own-pass/public-keys.ts`, under that actor, with an end date **at most 180 days
ahead**:

```ts
export const OWN_PASS_PUBLIC_KEYS: OwnPassPublicKeys = {
  owner: [
    {
      validUntil: '<YYYY-MM-DD, at most 180 days from today>',
      publicKey: `-----BEGIN PUBLIC KEY-----
...
-----END PUBLIC KEY-----
`,
    },
  ],
};
```

A public key is safe to commit. It works after the change is committed, pushed and deployed. Put a calendar reminder
two weeks before the end date: after it, passes from that key are refused (`key-retired`).

## The server key, for deploys and backups (once)

Deploys and backups run with nobody signed in, so the server signs for itself as the actor `deploy`. Run these on the
server over ssh. Nothing secret is printed.

```bash
sudo install -d -m 0755 /etc/claw   # the deploy user must be able to enter it
sudo sh -c 'umask 077; test -e /etc/claw/own-pass-deploy.key || openssl genpkey -algorithm ed25519 -out /etc/claw/own-pass-deploy.key'
sudo chown root:deploy /etc/claw/own-pass-deploy.key
sudo chmod 0640 /etc/claw/own-pass-deploy.key
sudo openssl pkey -in /etc/claw/own-pass-deploy.key -pubout
```

The last command prints the **public** key. Add it under `deploy` as in step 2. A pass is checked by the watchdog
that is already running, so the release that ships the key still reports `not accepted`; after it, the deploy and the
backup print `own-work pass: accepted ...`. Each asks for 30 minutes; longer work is alerted as usual. Without a key they print that there is none and carry on.

A server pass may name only `database`, `container` and `server`. It covers no event seen from a public address.

## 3. Sign and submit (each time, before the work)

Submit from the same network the work will come from: web events are matched to the address you submit from.

```powershell
$env:OWN_PASS_BASE_URL = 'https://claw-ai.co'
$env:OWN_PASS_ADMIN_TOKEN = (Read-Host 'Admin access token')
node scripts/watchdog/own-pass.mjs send owner database,server 60
Remove-Item Env:OWN_PASS_ADMIN_TOKEN
```

- Scopes: `database`, `container`, `server` (server logs), `web`, `auth` (labels nothing today). Ask only for what
  you will touch.
- Minutes: 1 to 120. Sign again for longer work.
- The token is the access token of your signed-in admin session. Do not save it anywhere.
- `accepted` means it is active. Alerts it covers show your actor name in **Admin > Security watchdog**.

| Refusal         | What to do                                                                |
| --------------- | ------------------------------------------------------------------------- |
| `bad-signature` | The public key is missing, wrong, under another actor or not yet deployed |
| `expired`       | Sign a new one                                                            |
| `not-yet-valid` | Correct your PC clock                                                     |
| `replayed`      | Already accepted once; sign a new one                                     |
| `key-retired`   | The key is past its end date, or dated more than 180 days ahead: rotate   |
| `401` or `403`  | The admin token is old or not an admin's                                  |

An alert still arrives when the work is outside the window, the scope or your address, or is not a kind the watchdog
lists as ordinary work. Treat an unexpected one as real: [alert triage](runbook-watchdog-alert-triage.md).

## 4. Rotate (before the end date)

1. Move the old key file aside (`own-pass-<actor>.key`), then run `keygen` again.
2. **Add** the new public key beside the old one in `public-keys.ts`, commit, push, wait for the deploy.
3. Remove the old entry in the next change and delete the old key file.

For the server key, generate to `own-pass-deploy.key.new` first, list both public keys, deploy, then move the new file
over the old one.

## 5. Revoke

- **One pass:** it ends by itself, in 2 hours at most. Shorter passes are the best protection.
- **A key (lost, leaked or no longer wanted):** remove that entry from `public-keys.ts`, commit, push and wait for the
  deploy. No new pass from it is accepted.
- **Passes already accepted keep working until they end**, even after the key is removed. To stop them now, after the
  key removal is live, delete that actor's documents from the `watchdog_own_passes` collection in the watchdog's
  database.

Alerts already labelled stay labelled. After a leak, read them all and change the admin password too.

## 6. Block an address by hand

Uses the same admin environment variables as step 3.

```powershell
node scripts/watchdog/block-ip.mjs list
node scripts/watchdog/block-ip.mjs block 11.22.33.44 "scanning the sign-in page"          # shows, does nothing
node scripts/watchdog/block-ip.mjs block 11.22.33.44 "scanning the sign-in page" --yes
node scripts/watchdog/block-ip.mjs unblock <block id>
```

The block lasts 24 hours and is applied by the host helper like an automatic one. No account is touched. It works even
when automatic blocking is switched off. A refusal names the rule: `protected-network`, `own-address`, `own-request`,
`search-crawler`, `recent-admin` (used the admin API in the last 7 days), `already-blocked`, `active-cap`,
`hourly-cap`, `crawler-ranges-unavailable`, `admin-check-unavailable`, `not-one-address`. There is no override.
