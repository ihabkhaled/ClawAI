# Deep research: today's money, queue and lifetime rules pinned by tests

Date: 2026-12-30. Commit: the commit that adds this record. Evidence:
[QA record](../qa-evidence/2026-12-30-deep-research-rule-pins.md).

Before: several current rules had no test, so a later change could alter them without a red run: the kept share of a
bought budget, a plan with 0 included jobs, the claim order edges, the retention sweep, the 24-hour lifetime and the
settlement call of each job status. The research service guide said the retention sweep wipes a job's texts.
After: specs in auth-service and research-service pin those rules as they are (tags `DR-101`, `DR-102`), and the guide
says the sweep deletes the job row.
Money: nothing changed. No product code, price, limit or setting was touched.
The queue order, sweep and lifetime pins describe today. A change to those rules rewrites them on purpose.
Not proven: nothing was run on a deployed build.
