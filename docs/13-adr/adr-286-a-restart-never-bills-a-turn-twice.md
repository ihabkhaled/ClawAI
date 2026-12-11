# ADR-286: A restart never bills a turn twice, and never leaves a run silent

**Status**: Accepted
**Date**: 2026-12-11

## Context

Production runs four chat-service replicas and every deploy restarts them.

- `message.routed` is acked after the turn ends. A restart before the answer is stored delivers it again, and the
  whole turn ran again, including its charges. auth-service reuses a credit hold for a repeated request id only while
  the hold is open, and the quota count has no request id at all.
- Compare and the nine labs run in memory. A shutdown hook reported them as interrupted, but a killed process
  (SIGKILL, out of memory) runs no hook, so its threads waited for ever.

## Decision

1. **Claim before billing.** A new table `chat_turn_charges` has primary key `(turn_key, slot)`. The turn key is the
   message id plus the event timestamp, so a redelivery matches and a regenerate does not. Inside a routed turn,
   `finalizeCredit` and `recordUsage` claim the next slot of their kind; when another delivery holds it, the credit
   hold is released and the quota is not counted. Both live in `AccessControlService`, which every settlement of a
   turn already passes.
2. **The turn is still answered.** The user gets the answer and pays once. The platform pays the provider for the
   repeat.
3. **One generation slot per turn** for image, video, audio and file generation, which their own services bill. A
   later delivery starts none.
4. **A failed claim bills as usual.** A double charge then needs a restart in the same moment; refusing instead would
   make every answer free while the table is unreachable.
5. **Lab runs are written down.** `chat_background_runs` holds one row per run with a 15 s heartbeat. Any replica
   sweeps rows 2 minutes silent, claims each with a conditional update so only one reports it, and stores the
   interrupted reply.
6. **No resume.** Stage outputs, the assembled context and the caller's token are held in memory only. Storing them is
   a feature of its own.

## Alternatives

- **A fixed request id per call.** Only protects an open hold, and the quota count ignores it.
- **Do not run the turn again.** Simpler, but a turn killed before it paid anything would be dropped.
- **An idempotency key in auth-service.** Stronger for the credit ledger, but a second service and a deploy order.

## Consequences

- Slots are counted by order, not by identity. A repeat that makes its calls in another order still bills no more
  settlements than the larger of the two runs made.
- A repeat after a crash is free to the user. A turn that crashes the process every time would repeat at the
  platform's cost, as it already repeated at the user's.
- A replica cut off from the database for over 2 minutes can have a live run reported as interrupted; the answer is
  still stored when it finishes.
- Not covered: coding-agent runs, allowances counted by other services, and a second `message.routed` that
  routing-service publishes with a new timestamp.
