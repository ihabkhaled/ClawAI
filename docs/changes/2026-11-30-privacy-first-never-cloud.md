# Privacy-first mode never uses a cloud model

**What changes for users.** Privacy-first used to answer with a cloud model (Claude) when no local model could be
reached. It no longer does. With no local model the message is refused, and nothing is sent to any provider. The text
to show: "Privacy-first mode only uses models on this server, and no local model is available. Start a local model or
choose another routing mode."

**For operators.** Production runs no local model runtime, so there every privacy-first message is refused. The same
protection now covers what happens after routing: learned calibration can no longer swap a local pick (privacy-first or
local-only) for a cloud one, the background analyzers and route planner no longer receive these prompts, and the
administrator's cloud-router replay refuses a stored privacy-first or local-only message.

**For client authors.** The refusal arrives on `message.routed` as provider `UNAVAILABLE`, model `NONE`, with
`routingRefusalCode: PRIVACY_FIRST_NO_LOCAL_MODEL`.
