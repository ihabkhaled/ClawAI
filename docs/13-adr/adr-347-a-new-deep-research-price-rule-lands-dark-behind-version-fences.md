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
9. **Who caused the end decides first** (owner, 2026-12-30). A cancel by the owner is charged what was used, or the full price
   of a part past its full-price share (decision 15), and is never compensated. A delivered report is charged when more than an admin-set share of its searches were answered; at or under
   it, and for every failure of ours, everything returns. In a delivered report an option that failed entirely
   costs nothing.
10. **A search is one unit, whatever the number of engines asked.** Counting requests would refund a good report because one vendor
    of several was down.
11. **A job given back stays given back** (2026-12-31). A report that arrives later is kept, and the platform carries it. A second answer that
    keeps money would charge a person who was told that everything returned.
12. **A stop by the owner is their cost, a stop by us is ours** (2026-12-31; owner: a cancel pays what was used). Chat tells the two apart, and
    only tokens the provider reported are charged. Without them the platform pays.
13. **A lost answer is asked again under the same name** (2026-12-31). A top-up, a report call and a settlement each give the same answer to a
    repeat, so a retry can neither charge twice nor strand money.
14. **The platform's monthly limit is decided under one lock** (2026-12-31), for starts, claims and top-ups, a top-up being asked for included.
15. **Past its full-price share the job itself, and each option, pays its full price, delivered or cancelled** (owner, 2026-12-31). Same admin
    setting for both, each part against its own price. The job's price is the accepted limit plus top-ups, less the options. Exactly on the
    share still pays the use. Before, only an option of a delivered report paid its full price.
16. **A failure of ours never decides that charge** (2026-12-31). Failed calls are not in the used cost. At or under the success share
    a cancel pays only the use of every part, and a delivered report nothing. A part with none of its own units answered never pays in full.
17. **The success share counts the job's searches and the options' units together** (owner, 2026-12-31), as built.

**Report retention (2026-12-31).** A report has its own expiry date: the days are frozen at the start (auth), the date
is written once after the job finishes (research), and reads check the date themselves instead of waiting for the
cleanup. This part runs for every job now; only the per-plan days wait for the switch.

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

Built since, still dark: the quote, the option picker and a cap for each option
([record](../changes/2026-12-30-deep-research-quote-and-option-caps.md)); top-ups, funding grants for the report writer and the server side of
the pause ([record](../changes/2026-12-30-deep-research-pause-topup-report-money.md), [fixes](../changes/2026-12-31-deep-research-money-fixes.md)).

Built on 2026-12-31, still dark: the web screens of the pause and the video and second-review options
([record](../changes/2026-12-31-deep-research-pause-screens-and-two-options.md)). The video option reads transcripts and
vendor-returned comments only.

Not built: pausing by the owner, the expiry of returned plan credit, and the writer of the cutover marker.

research-service and auth-service still send the fee fields to customers; removing them is a later release.

## Amendment 2026-12-31: the owner's own pause

The owner may pause and resume their own job with an accepted limit (switch off). Decided: the pause takes effect between
two slices, never under a running call; it moves no money; it is bounded by a length and a count held as registry
settings; and a pause nobody resumes ends as the owner's Finish now, not by resuming and spending on their behalf.
Rejected: resuming by itself (spends while the person is away) and a separate lapse reason (a second set of settlement
words for the same outcome).

## Consequences

- No price, charge or refund of an existing job changes because of the storage, the pure rule or the fences.
- Images older than the fences ignore the version; the deployer refuses them
  ([ADR-346](adr-346-the-deployer-refuses-an-image-below-the-price-floor.md)).
- The release that adds a version adds it to both lists, and also acts on cancels and deletes already recorded on such
  jobs, and returns their top-ups.

## Alternatives

- Change the formula in place: jobs already held would settle under terms their owner never accepted.
- Choose the rule by a setting or a date: an old image reads neither, and a rollback would settle wrongly.
- Reuse the old event with a new field: an older consumer ignores the field and writes the report.
