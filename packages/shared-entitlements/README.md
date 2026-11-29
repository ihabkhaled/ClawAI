## Audio tokens on the PAYG wire (2026-11-29)

`PaygReserveInput.audioPromptTokens` and `PaygFinalizeUsage.audioPromptTokens` are sent to auth only
when positive, so calls without audio send the same body as before.
