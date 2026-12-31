# ADR-346: The deployer refuses an image below the price floor

- Status: Accepted
- Date: 2026-12-30
- Asked by: the owner (no job above price rule 1 before a deploy floor exists)

## Context

A Deep research job stores the number of its price rule. Images from the guard release on leave an unknown rule alone.
Older images never read the column, so nothing in the database stops them from running, settling or refunding such a job.
They can come back by a manual rollback or by the automatic one.

## Decision

1. Each image of auth, research and chat declares the rules it runs in a Docker label.
2. `scripts/deploy-prod.sh` checks the target commit (the fence commit is an ancestor, the label and the fence file are
   there), filters rollback images by the label, and refuses a release that declares a rule above 1 while an unlabelled
   container of those services exists.
3. The floor is fixed in the script and always on. It reads no database marker, so it cannot fail open when one is
   unreadable. No environment variable skips it.
4. Unlabelled images stay rollback targets only while the recorded release has no label: that is the failed first rollout.
5. A test pins each label to the rule list in the code, so the label cannot claim more or less than the code does.

## Consequences

- Production cannot go back past the first labelled release through the deployer. A change is undone by a revert commit.
- In the worst case a failed deployment has no rollback image for a service and stays failed until fixed forward.
- A new price rule raises the three labels in the release that can run it. A moved fence file moves its path in the script.
- A person running `docker` by hand can still start an old image.

## Alternatives

- Ancestry only: a commit that reverts the guards still descends from them.
- A cutover marker in the database: unreadable during the very incident that needs a rollback.
- A check in auth-service before it starts a job: auth cannot see which images research and chat can be rolled back to.
