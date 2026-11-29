# Hostile text can no longer freeze the agent, audit and workspace services

## What changed for you

- **A long or hostile text no longer holds a service for seconds or minutes.** Text that a stranger, a signed-in user, a
  model or a mail sender controls could keep one of these services busy (and, because a service runs on one thread, deaf
  to every other request) for 4 to 100 seconds, or far longer. The same texts are now handled in a few milliseconds.
  Results are unchanged for normal text. Measured on 200,000 characters:

  | Where                                                                            | Before            | Now         |
  | -------------------------------------------------------------------------------- | ----------------- | ----------- |
  | Anonymous and signed-in feedback search text (blank lines, `[`, `![`, `<`)       | 13 to 25 s        | under 40 ms |
  | A mail's HTML body (a run of `<` with no `>`)                                    | 15 to 19 s        | under 1 ms  |
  | A GitLab write whose `baseUrl` ends in a long run of `/`                         | 13 to 16 s        | under 1 ms  |
  | A Gmail send with a long run of spaces before the last character and a signature | 15 to 17 s        | under 1 ms  |
  | A capability proposal made of repeated JWT headers (100 kB body)                 | 1.2 s per request | 22 ms       |
  | The check that refuses unsafe policy patterns (a run of `(`, both services)      | 41 to 55 s        | 14 ms       |
  | Trailing-slash trims (app URL, extension marketplace list)                       | 14 to 16 s        | under 1 ms  |

- **Found on the way: three more places with the same fault, now fixed.**
  - The single-sign-on callback (`POST agent/organizations/:slug/sso/callback`) is public. A posted response made of
    repeated `<Attribute Name="a"` held the agent service for 3.7 seconds at 20,000 characters and 105 seconds at 60,000
    (the cost grew with the cube of the length); repeated `<Issuer` and the other tags cost 0.7 to 4 seconds. Now every
    such response is answered (refused, 401) in under 20 ms on the real stack, and a genuine signed response is still
    accepted (200).
  - The marketplace sandbox checks (`$(`, `curl ... | sh`, `wget ... | sh` in a listing's steps) took 3.7 to 9.3 seconds on
    200,000 characters; now under 1 ms.
  - Slack channel references (`<#C024BE91L|general>`) found in synced objects: 0.37 seconds for one stored object (65,536
    characters), 5.7 seconds at 200,000; now under 1 ms.
- **Second pass.** A reviewer measured the single-sign-on reading at larger sizes and found it still slowed by a text of
  thousands of `Name="` markers and one far `>` (1,000,000 characters took 1.3 s, 3,200,000 took 13 s). That is fixed
  too (5 ms and 20 ms), with the answers unchanged.
- **One real bug fixed.** An anonymous feedback message holding a link such as `[a](&#x110000;)` (a character number past
  the end of Unicode) crashed the request with a server error. It is now stored like any other message.

## Where

- Agent service: policy-pattern check, JWT shape in capability proposals, trailing-slash trims, SAML response reading,
  marketplace sandbox terminal checks.
- Audit service: feedback search text (links, images, quotes, tags) and the numeric-entity decode.
- Workspace service: policy-pattern check, GitLab URL trims, Gmail signature and HTML body, Slack channel references.
- Notes: each service's `CLAUDE.md` and service guide, QA record `docs/qa-evidence/2026-11-29-ops-linear-text.md`.

## Proof

Each replaced pattern has a test that runs the old pattern and the new code on thousands to hundreds of thousands of small
generated texts and requires the same result (the SAML reading is checked against a digest of the old answers on 895,923
generated texts, so no element-matching pattern is kept in a test), plus a test that gives 200,000 hostile characters and
requires an answer within 500 ms.

## Still open

- A policy or recipe pattern that an administrator or a user WRITES (`~=` in a recipe, an agent access-policy regex) is
  still run by the regular-expression engine on up to 100 kB of proposal text. Only the nested-quantifier check guards it.
- The SAML callback accepts any response whose signature verifies against the certificate the response itself carries and
  whose issuer text equals the organization's expected issuer; the stored certificate fingerprints are never compared.
  Nothing creates a session from it yet, but it must be fixed before it does.
