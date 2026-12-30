# ADR-347: A new Deep research price rule lands dark, behind a version on every job

- Status: Accepted. Records what waves 0 and 1 landed, and the start, end and view of a job under the rule (2026-12-30).
  No released image runs the new price rule yet.
- Extends: [ADR-307](adr-307-deep-research-is-a-research-mode-and-a-paid-job.md),
  [ADR-311](adr-311-a-deep-research-is-bought-with-a-budget-and-stops-at-its-money-cap.md),
  [ADR-343](adr-343-a-setting-can-be-confidential-or-move-in-whole-steps.md).

## Context

The next rule prices a job differently from ADR-311 and needs new states, rows and an enum value. Money already held must
stay correct while services are rolled out one by one, and after a rollback to an image that has never heard of the rule.

## Decision

1. **The rule is pure functions beside the old one**, in auth-service. Three questions are answered apart: who may start,
   how it is paid, which money limit stops it. A price is split into one base line and option lines; an option is judged
   against two admin-set shares of its price. All amounts are whole numbers, and the charge never passes the budget.
2. **Missing terms refuse.** Without a readable, in-range set of terms there is no price. The margin setting is confidential
   (ADR-343) and its default means "not set".
3. **Storage ships before its writers.** New enum values sit alone in their migrations, each with a rollback file
   ([runbook](../11-runbooks/runbook-deep-research-storage-rollback.md)).
4. **Every job and admission carries its rule** (`pricePolicyVersion`, empty = the existing rules). An image runs only the
   versions it lists in code, never in a setting. Money is kept only when auth-service and the caller both run the row's
   rule; giving everything back is never refused.
5. **An unknown job is left alone, not ended.** The filter is in the query, so it never blocks the jobs behind it.
6. **A new event name** carries the hand-over of a newer job, so an older chat-service has no queue for it.
7. **Readers first.** The web reads the pause states, and reads budget terms without the fee, before any server changes.

8. **research-service sends facts, auth-service computes every amount** (2026-12-30). A job's whole budget is charged at its
   start and what is not owed goes back once at its end, from terms frozen on the row.
9. **Who caused the end decides first** (owner, 2026-12-30). A cancel by the owner is charged exactly what was used and is never
   compensated. A delivered report is charged when more than an admin-set share of its searches were answered; at or under
   it, and for every failure of ours, everything returns. An option past its full-price share costs its whole price, only in a
   delivered report; an option that failed entirely costs nothing.
10. **A search is one unit, whatever the number of engines asked.** Counting requests would refund a good report because one vendor
    of several was down.

## Contracts

| Where                                         | What                                      | Meaning                                                                               |
| --------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------- |
| auth `internal/deep-research/admit`, `settle` | optional `pricePolicyVersion`             | the newest rule the caller can run (admit), the rule it used (settle)                 |
| auth `settle`                                 | optional `cause`, `lines`, `cancelledAt`  | needed to keep money of a rule 2 job; without them 409 and the job stays owed         |
| auth `internal/deep-research/money`           | `{ money }`                               | what the owner sees, at the customer's price; reads only                              |
| research job view                             | optional `money`, `pause`                 | absent for a job of the older rules                                                   |
| auth answer                                   | 409 `DEEP_RESEARCH_PRICE_POLICY_UNKNOWN`  | this image does not have the row's rule; nothing changed                              |
| auth answer                                   | 409 `DEEP_RESEARCH_PRICE_POLICY_MISMATCH` | caller and row name different rules; nothing changed                                  |
| research report write-back                    | 503 `DEEP_RESEARCH_PRICE_POLICY_UNKNOWN`  | the writer keeps the report and sends it again                                        |
| event                                         | `research.deep_job.priced_sources_ready`  | hand-over for a rule above 1; nothing sends it yet                                    |
| system setting                                | `deep_research.price_policy_cutover_at`   | present = no new start under the old rules (administrators exempt); nothing writes it |

```mermaid
sequenceDiagram
    participant R as research-service
    participant A as auth-service
    R->>R: is the job's rule in my list?
    alt not listed
        R->>R: leave the job as it is, take the next one
    else listed
        R->>A: settle (CONSUME, rule when above 1)
        A->>A: do I and the caller run the row's rule?
        alt yes
            A-->>R: settled
        else no
            A-->>R: 409, nothing changed, the job stays owed
        end
    end
```

## Not built

The quote and the option picker (no caller sends options yet), a spending cap for each option while a job runs, top-ups,
funding grants for the report writer, the server side of the pause states, the expiry of returned plan credit, a deploy floor that refuses images older than the fences, and the writer of the cutover
marker. research-service and auth-service still send the fee fields to customers; removing them is a later release.

## Consequences

- No price, charge or refund of an existing job changes because of the storage, the pure rule or the fences.
- Until the deploy floor exists, no job of a higher rule may be started: images older than the fences ignore the version.
- The release that adds a version adds it to both lists, and also acts on cancels and deletes already recorded on such
  jobs, and returns their top-ups.

## Alternatives

- Change the formula in place: jobs already held would settle under terms their owner never accepted.
- Choose the rule by a setting or a date: an old image reads neither, and a rollback would settle wrongly.
- Reuse the old event with a new field: an older consumer ignores the field and writes the report.
