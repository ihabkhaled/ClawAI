# Deep research: told when a job waits, and shown the amounts before cancel or finish

Date: 2026-12-31. Services: auth-service, research-service, web, shared types. Dark: only jobs with an accepted limit,
and none is sold yet.

## Before

- A job could wait at its limit with a deadline and its owner was not told.
- The cancel and finish questions explained the rule in words, with no amount.
- Pause and resume left no audit line.

## After

- A notice (in-app, email, push by the person's settings; 13 languages) when a job waits at its limit, once per pause.
- The cancel question shows what a cancel costs and returns now, from the function that settles a cancel. The finish
  question shows what was used so far and the accepted limit.
- Audit lines `pause` and `resume`.

## Why

Plan tasks 3.4 and 3.5: a question with a deadline must reach its owner, and a person sees the amount before they answer.

## Deploy and rollback

auth-service first (it must know the new notification kind), then research-service and the web app. No migration, no
setting. Rollback: revert; an older auth-service drops the new notice.

## Left open

Redirecting the remaining work with a new estimate is not built. A resume does not re-check the plan or a suspension.
