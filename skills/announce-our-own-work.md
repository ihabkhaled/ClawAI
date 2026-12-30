---
name: announce-our-own-work
description: Before server, database, container or live-site work that the security watchdog would alert on: send a signed own-work pass, and block an address only through the watchdog.
validation_lane: the hooks (git commit, then git push) gate this change for its type — rules/23 gate matrix
---

# Skill: Announce our own work to the security watchdog

For Claude, the ClawAI agent, Codex and people. Full steps and key setup:
[runbook](../docs/11-runbooks/runbook-watchdog-own-work-pass.md).

## Before the work

1. Deploys and backups send their own pass. Do nothing for them.
2. Anything else on the live server or site: ask the owner to run, with your actor name and only the scopes needed:
   `node scripts/watchdog/own-pass.mjs send <owner|claude|clawai-agent|codex> <scopes> <minutes>`
3. `accepted` means active. A refusal is not a reason to skip the work or to quiet the watchdog; report it.

## Never

- Read, print, copy or commit a private key, or ask for the owner's admin token in a chat.
- Run tests against production to "prove" the pass.
- Block with `fail2ban-client` or a firewall command. Use `scripts/watchdog/block-ip.mjs`, and only when the owner asks.

## After

Read the alerts labelled with your actor name. Anything you did not do is a real alert.
