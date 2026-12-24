---
name: connect-a-platform-in-chat
summary: Add or change a platform a normal chat message can ask to connect and then use - catalogue entry, vendor app, the local proof stack, the cards, every chat surface, the honest claims (ADR-324).
task_keywords:
  [
    platform connection,
    connect a platform,
    mcp server,
    oauth app,
    connect card,
    consent card,
    plugin tool in chat,
    connections page,
  ]
applies_to: [claw-plugin-service, claw-chat-service, claw-frontend]
required_rules:
  [
    59-chat-surfaces-are-one-pipeline,
    69-security-pass-on-every-change,
    76-business-and-operational-numbers-are-registry-settings,
    60-qa-evidence-is-mandatory-and-machine-checked,
  ]
required_context: [chat-surface-parity-map]
affected_workspaces: [claw-plugin-service, claw-chat-service, claw-frontend]
required_tests: [vitest, playwright]
required_docs:
  [
    docs/13-adr/adr-324-a-normal-message-can-ask-to-connect-a-platform-and-then-use-it.md,
    docs/02-business-product/platform-connections.md,
    docs/11-runbooks/runbook-platform-app-setup.md,
  ]
validation_lane: git commit + git push - the hooks gate the change (rules/23 gate matrix)
---

# Skill: Connect a platform in chat

Decision: [ADR-324](../docs/13-adr/adr-324-a-normal-message-can-ask-to-connect-a-platform-and-then-use-it.md). Product page:
[platform-connections](../docs/02-business-product/platform-connections.md).

## Order of work

1. **Prove it against fakes first.** The proof kit is test code only:
   `apps/claw-plugin-service/src/modules/__tests__/proof-kit` (`buildProofWorld` gives a fake sign-in provider, a fake MCP server and
   an egress guard that is the real one). Rehearse the vendor's behaviour there (confidential client, refresh rotation, revoke,
   a 401 challenge, a poisoned tool result) before touching a real account.
2. **Never open the guard.** The kit injects a resolver and a transport into `SafeEgressManager`. Do not add a switch, an env var or a
   flag in production code to reach a private address or a plain-HTTP host. Fake hosts end in `.example.com`.
3. **Catalogue entry** (K2 module `catalogue`): slug, category, risk class per tool (READ, WRITE, DESTRUCTIVE), whether an app is
   needed. A platform with no hosted server that accepts an ordinary app is not listed.
4. **Vendor app**, when one is needed: [runbook-platform-app-setup](../docs/11-runbooks/runbook-platform-app-setup.md). The callback is
   `https://<host>/api/v1/plugins/oauth/callback`. The secret is typed on Admin > Plugins > OAuth apps and sealed; never in a file,
   a chat, a log or an audit row.
5. **Chat.** The need step, the connect pause and the loop live in `claw-chat-service` and reach every surface in
   `PLUGIN_TOOL_SURFACES`. Update [chat-surface-parity-map](../context/chat-surface-parity-map.md) row by row and
   `plugin-surfaces.parity.spec.ts` for each surface. REPAIR, VERIFY, CRITIC, JUDGE, AGENT and DEEP_RESEARCH get no tools; a
   local-only thread gets no tool and no card.
6. **Cards and page** (frontend): connect card, consent card, Connections page, admin form. Strings are in all 13 locales. Specs use
   test ids and button order, not locale text.
7. **Numbers** are admin settings (rule 76), the master switch is `connections.autoSuggest`.
8. **Claims.** Name no platform on a public page until it passed the proof stack and one real sign-in. No "100+", no logo wall.

## Tests that must exist

another user's id, no consent, denied, expired, revoked, tainted turn, reload while waiting, Stop pressed, plugin-service down,
local-only, plan cap, and each surface touched. Run the specs on Linux or CI: on a Windows machine with Smart App Control the repo's
vitest config cannot load its native compiler (a throwaway config without it works for hand-built classes).

## Traps

- A fake secret must not look like a real token; use `fake-secret-0001`, never a vendor prefix.
- The in-memory consent store of the integration specs is a twin of the two repositories; change both together.
- A pending request is one per user, slug and conversation; a second Compare lane with the same question reuses the card.
- A tool result is data. It is fenced as untrusted and never decides a permission.
