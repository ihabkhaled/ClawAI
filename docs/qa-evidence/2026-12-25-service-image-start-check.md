# QA evidence - service-image-start-check

Batch: service-image-start-check
Date: 2026-12-25
Commits: (filled by the lead after committing)
Verdict: PARTIAL

| Lane | What                                                     | Status         | Evidence or reason                                                                                                                                                                           |
| ---- | -------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)      | PASS           | `node --test tools/__tests__/start-service-image.test.mjs`: 8 pass, 0 fail.                                                                                                                  |
| L02  | Typecheck, lint and build (touched workspaces)           | PASS           | `lint-files --max-warnings 0` and `prettier --check` on the three new files; `npm run docs:refs` OK. Plain JavaScript tools, no typecheck step.                                              |
| L03  | Manual API test with the log line proving the branch ran | PASS           | `agent-service`: PASS. A copy without the `EntitlementsModule` registration: FAIL, "Nest can't resolve dependencies of the PermissionGuard (Reflector, ?)", exit 1. `threads-service`: PASS. |
| L04  | Manual browser test with screenshots                     | NOT_APPLICABLE | No screen changed.                                                                                                                                                                           |
| L05  | Automation e2e                                           | NOT_APPLICABLE | The script is itself the end-to-end run, recorded in L03.                                                                                                                                    |
| L06  | RBAC across roles                                        | NOT_APPLICABLE | No route or permission changed.                                                                                                                                                              |
| L07  | Device matrix                                            | NOT_APPLICABLE | No UI change.                                                                                                                                                                                |
| L08  | UAT                                                      | NOT_APPLICABLE | Developer tool; nothing a product user touches.                                                                                                                                              |
| L09  | Product verification                                     | PASS           | The failure that caused a rolled-back release is now reported before a push (L03).                                                                                                           |
| L10  | Business verification                                    | NOT_APPLICABLE | No price, limit or plan changed.                                                                                                                                                             |
| L11  | Regression                                               | PASS           | No service code changed. Other containers were not touched; no container or network of the check is left.                                                                                    |
| L12  | Security                                                 | PASS           | No published port, internal network, no `.env` read, secrets made per run, passed by variable name and redacted from printed lines; `certs/` mounted read-only.                              |
| L13  | Performance and accessibility                            | NOT_APPLICABLE | Not part of the product.                                                                                                                                                                     |
| L14  | i18n                                                     | NOT_APPLICABLE | No text of the product changed.                                                                                                                                                              |
| L15  | Docs, knowledge delta and GitHub gates read              | NOT_RUN        | Docs updated; GitHub is read by the lead after the push.                                                                                                                                     |

## Findings

- A throwaway RabbitMQ probed with `rabbitmq-diagnostics` as root never became ready. The script probes the port.
- Without the TLS certificate paths a service answers plain HTTP and its compose health command fails. The script sets
  them when compose mounts `certs/`.
- A failed store could leave a sibling container that was still being created. Cleanup now waits for every start.

## Open gaps

- L15: the lead, after the push.
- Only two of the services were started. The others may need `--env` for a variable the script cannot make up.
- Not run on Linux, where a private key readable by its owner only would make the service fall back to HTTP.
