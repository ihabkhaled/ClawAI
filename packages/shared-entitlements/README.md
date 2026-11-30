## Audio tokens on the PAYG wire (2026-11-29)

`PaygReserveInput.audioPromptTokens` and `PaygFinalizeUsage.audioPromptTokens` are sent to auth only
when positive, so calls without audio send the same body as before.

## Settled holds and the client on the wire (ADR-238, 2026-11-30)

`finalizeQuota` accepts `settledReservationIds`: auth then keeps the counters and daily ledger but writes no second
usage row for a call whose credit hold already wrote one. `PaygMeter` reserve and the adapter send `clientKind` only
when it is known, so an older caller and an older server see the same bodies as before.
