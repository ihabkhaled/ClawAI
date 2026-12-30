# Runbook: the watchdog's automatic blocks and AI analysis

What this is for: installing the blocker on the server, undoing a block, switching it off, and switching AI analysis
on. Why it works this way: [ADR-282](../13-adr/adr-282-watchdog-blocks-confirmed-attackers-for-a-day-and-ai-only-advises.md)
and, for the AI analysis, [ADR-290](../13-adr/adr-290-the-watchdogs-ai-analysis-uses-no-quota-and-only-the-watchdog-can-run-it.md).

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

Admin page: **Blocks > Unblock**. It lifts the address, the accounts blocked with it and their devices, and protects the
address from automatic blocking for 7 days. After a day the address block ends by itself but the accounts stay blocked
up to 7 days: the button is then in the history, on the same block.

- "Could not unblock": auth-service did not answer, nothing changed; try again.
- One account still blocked: another address may have blocked it too (undo that one), or an administrator banned it. The
  unban in the user's admin page frees one account whatever blocked it.
- Administrators are never blocked by account or device, only possibly by address.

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

1. A connector for the provider must be set up and working, with the model exposed. Any chat provider except AWS
   Bedrock, llama.cpp and custom providers.
2. **Admin > Security watchdog > AI analysis**: switch it on, pick the provider and model, save.
3. New high alerts are analysed when their e-mail is about to leave, or by the once-a-minute timer. There is no button.
4. The alert e-mail and its reminder include the explanation. It is missing when the model took more than 10 seconds,
   failed or was throttled. Log line for a slow model: `ai-alerts: too slow, the email leaves without it`.

It uses no credit and has no spend limit: at most 3 calls a minute and 30 an hour, fixed in code. Set a budget on the
provider account if the money matters.

| What you see                       | What to do                                                                                   |
| ---------------------------------- | -------------------------------------------------------------------------------------------- |
| Save says `AI_MODEL_UNKNOWN`       | Expose the model under Connectors, or pick another.                                          |
| Save says `AI_CATALOG_UNAVAILABLE` | connector-service is not answering. Switching off still works.                               |
| An analysis failed, connector      | The connector is missing or disabled, or its base URL is not `https`.                        |
| Some alerts have no explanation    | The throttle is full (**callsLastHour** on the page). The timer takes the newest ones later. |

"No working connector for this provider" means the connector is missing or disabled. The analysis never blocks anyone.
