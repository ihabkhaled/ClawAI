# The deployer refuses an image that cannot fence a newer Deep research price rule

Date: 2026-12-30. Area: deployment (`scripts/deploy-prod.sh`), the auth, research and chat images.

## Before

An image from before the old-image guards could be deployed with `CLAW_DEPLOY_ALLOW_ROLLBACK=1`, or put back by the
automatic rollback from a kept `:claw-rollback` tag. It would take a job of a newer price rule and price it the old way.

## After

- The auth, research and chat images carry `LABEL claw.deep-research.price-rules="1"`.
- A target commit without the fence commit, the labels or the fence files is refused. No override skips it.
- A rollback never picks an unlabelled image for those services, except when the labelled release itself never got recorded.
- A release that declares a rule above 1 is refused while any of their containers runs an unlabelled image.

**No price, charge, refund or answer changes.** Every image still runs rule 1 only.

## Why

No job of a higher rule may start while an older image could be running or come back. Data alone cannot stop an image that
does not read the column, so the deployer does ([ADR-346](../13-adr/adr-346-the-deployer-refuses-an-image-below-the-price-floor.md)).

## Rollback

Once this release is recorded as deployed, production cannot be taken back to an earlier one by the deployer. Undo a change
by reverting it in a new commit. How it behaves: [2.5b](../PRODUCTION_DEPLOYMENT.md#25b-the-price-floor-images-that-may-never-run-again).

## Left open

- A person who starts an image by hand is not stopped; the check command is in 2.5b.
- The release that ships this is rolled out by the previous deployer, so its own failure is handled by the old rules.
