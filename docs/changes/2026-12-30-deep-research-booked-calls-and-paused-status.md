# Deep research: the web reads paused statuses; booked search calls are checked

Date: 2026-12-30. Built by an AI agent on the owner's request.

## Before

- The web knew five live and final statuses. A new one would have shown an empty label and stopped the polling.
- Nothing compared the ledger with the requests a fake vendor really received.

## Now

- The web knows `EXTENDING`, `PAUSED_BUDGET`, `PAUSED_OWNER` and `WAITING_REMOTE`, shows why a job waits, keeps asking
  about a status it does not know, and bounds polling by the decision deadline.
- DR-316 confirms one booking per request for one-call engines, paged engines and cached answers. It also found cases
  that do not match; they are listed in the research service guide and are not fixed here.

## Next

- The server must write these statuses and `pause` as described in `docs/05-frontend/deep-research.md`.
- When it does, research-service's own "is this job active" checks, the list filter and the dashboard counts must
  learn the same statuses in the same release.

## Constraints

- No control was added: a button appears only when the server offers the action.
- No new setting: the two polling intervals are fixed client timings with an invariant note.
