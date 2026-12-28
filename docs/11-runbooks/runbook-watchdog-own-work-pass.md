# Runbook: tell the watchdog "this is our own work"

A signed pass makes the watchdog name your work on its alerts instead of emailing or blocking. It hides nothing.
Why it works this way: [ADR-332](../13-adr/adr-332-our-own-work-is-named-by-a-signed-short-lived-pass.md).

**Never commit, paste, print or send a private key** (`own-pass-*.key`). Only the public key leaves your PC.

Run every command on your PC, in PowerShell, from the repository folder. The examples use the actor `owner`; the
others are `claude`, `clawai-agent`, `codex` and `deploy`.

## 1. Make the key (once)

```powershell
node scripts/watchdog/own-pass.mjs keygen owner
```

The private key is saved to `%USERPROFILE%\.clawai\own-pass-owner.key` and is not shown. Windows ignores the
owner-only file mode, so keep that folder out of cloud sync and shared backups. It refuses to overwrite an old key.

## 2. Give the watchdog the public key

The command printed a block starting `-----BEGIN PUBLIC KEY-----`. Put it in
`apps/claw-security-watchdog/src/own-pass/public-keys.ts`, under that actor:

```ts
export const OWN_PASS_PUBLIC_KEYS: OwnPassPublicKeys = {
  owner: `-----BEGIN PUBLIC KEY-----
...
-----END PUBLIC KEY-----
`,
};
```

A public key is safe to commit. It works after the change is committed, pushed and deployed.

## 3. Sign and submit (each time, before the work)

Submit from the same network the work will come from: web events are matched to the address you submit from.

```powershell
$env:OWN_PASS_BASE_URL = 'https://claw-ai.co'
$env:OWN_PASS_ADMIN_TOKEN = (Read-Host 'Admin access token')
node scripts/watchdog/own-pass.mjs sign owner database,server 60 | node scripts/watchdog/own-pass.mjs submit -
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
| `401` or `403`  | The admin token is old or not an admin's                                  |

An alert still arrives when the work is outside the window, the scope or your address, or is not a kind the watchdog
lists as ordinary work. Treat an unexpected one as real: [alert triage](runbook-watchdog-alert-triage.md).

## 4. Revoke

- **One pass:** it ends by itself, in 2 hours at most. Shorter passes are the best protection.
- **A key (lost, leaked or no longer wanted):** remove that actor's entry from `public-keys.ts`, commit, push and
  wait for the deploy. No new pass from it is accepted.
- **Passes already accepted keep working until they end**, even after the key is removed. To stop them now, after the
  key removal is live, delete that actor's documents from the `watchdog_own_passes` collection in the watchdog's
  database.
- **New key:** delete the old `.key` file, then repeat steps 1 and 2.

Alerts already labelled stay labelled. After a leak, read them all and change the admin password too.
