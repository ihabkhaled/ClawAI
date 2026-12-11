# Runbook: the watchdog's automatic blocks and AI analysis

What this is for: installing the blocker on the server, undoing a block, switching it off, and switching AI analysis
on. Why it works this way: [ADR-282](../13-adr/adr-282-watchdog-blocks-confirmed-attackers-for-a-day-and-ai-only-advises.md).

## Install (once, after the deploy that brings it)

```bash
cd /srv/clawai
sudo bash infra/host/install-fail2ban-rules.sh --check
sudo bash infra/host/install-fail2ban-rules.sh --admin-ip "${SSH_CLIENT%% *}"
```

The installer adds the `claw-watchdog` jail and installs and starts `claw-watchdog-blocker.service`. It ends with
`claw-watchdog-blocker.service is running and reports no errors`. Run it again after a deploy that changes
`infra/fail2ban/` or `infra/host/claw-watchdog-blocker.*`.

The watchdog container must have been recreated by the deploy: it needs the `/var/lib/claw-watchdog-blocks` mount.

Then open **Admin > Security watchdog > Blocks**. It must say "The server is applying blocks."

## Undo one block

Admin page: **Blocks > Unblock**. The address is also protected from automatic blocking for 7 days.

If you are the one blocked, use another network (or the provider's console) and run:

```bash
sudo fail2ban-client set claw-watchdog unbanip <ip>
```

Then unblock it in the page too, or the helper puts it back within seconds.

## Switch automatic blocking off

Admin page: the switch on **Blocks**. Existing blocks stay until they end or you unblock them.

Everything off, from the server:

```bash
sudo systemctl disable --now claw-watchdog-blocker.service
sudo fail2ban-client stop claw-watchdog
```

## Look at it

```bash
sudo fail2ban-client status claw-watchdog          # the addresses blocked now
sudo cat /var/lib/claw-watchdog-host/blocker.json  # what the helper applied, refused, and its errors
sudo cat /var/lib/claw-watchdog-blocks/requests.json
sudo journalctl -u claw-watchdog-blocker -n 50
```

## What the page warns about

| Warning                      | What to do                                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Helper not installed         | Run the install commands above.                                                                                          |
| Helper stopped reporting     | `sudo systemctl restart claw-watchdog-blocker`, then read its journal.                                                   |
| Firewall rule set missing    | Run the installer again.                                                                                                 |
| Helper reports errors        | Read `errors` in `blocker.json`.                                                                                         |
| Block list cannot be written | Check `/var/lib/claw-watchdog-blocks` is owned by uid 1001.                                                              |
| Admin sign-ins not read yet  | The watchdog cannot read the nginx access log. Nothing is blocked until it can; it retries every 5 s, no restart needed. |

## Why an address was not blocked

The **History** list shows each confirmed attack that was not blocked, with the reason: private or own address, search
crawler, recent admin, unblocked by an admin, or a limit (100 at once, 20 an hour).

## AI analysis

1. A Gemini or OpenAI connector must be set up and working.
2. **Admin > Security watchdog > AI analysis**: switch it on, set the daily spend limit, save.
3. New high alerts are analysed when their e-mail is about to leave, or within a minute (3 at a time). Any alert can be
   analysed from its details.
4. The alert e-mail and its reminder include the explanation. It is missing when the model took more than 10 seconds or
   failed; the AI analysis page shows which. Log line: `ai-alerts: too slow, the email leaves without it`.

"No working connector for this provider" means the connector is missing or disabled. The analysis never blocks anyone.
