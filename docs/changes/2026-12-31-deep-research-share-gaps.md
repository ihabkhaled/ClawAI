# Deep research shared links: a suspended owner is checked on the read

## Before

A suspended or banned owner's public links were removed only by the `user.deactivated` event. The publisher drops an
event when the broker channel is down, so the links could stay live. The Deep research admin routes took the edge's
75m default body.

## After

Every read of a live link (and of its translation) asks auth-service whether the owner is blocked. Blocked: one 404 and
the links are removed. No answer: 503. The admin routes have their own location with a 64k body in both nginx configs.

## Why

Review findings on the public share links
([ADR-355](../13-adr/adr-355-a-private-deep-research-link-keeps-its-token-out-of-every-url.md)). Two other findings were
not real: visitors behind nginx are already counted apart by `X-Real-IP` (a test now pins it), and the consent check
and the constant-time comparison behave as intended.

## Rollout

No migration, no new setting. auth-service already has the route. Reload nginx with the new config. Rollback: previous
research image and nginx config.
