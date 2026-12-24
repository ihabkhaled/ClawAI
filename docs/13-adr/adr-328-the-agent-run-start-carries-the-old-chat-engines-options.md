# ADR-328: The agent run start carries the old chat engine's options

- Status: Accepted
- Date: 2026-12-24

## Context

The old chat engine sends a message with options the Runtime V2 run start (`POST /chat-messages/runtime/runs`) could not
carry: workspace context, a research mode and provider, a routing mode, a usage label and a promise not to change
anything. Without them the old engine cannot be retired.

## Decision

`runtimeStartSchema` (still strict) gains six optional fields; a request without them parses to the same object as before
and stores, charges and publishes exactly the same.

- `workspaceContext`: text with its own size limit, the registry setting `chat.runtimeV2WorkspaceContextMaxBytes` (default
  262,144 bytes, 1,024 to 1,048,576). The schema only knows the fixed ceiling (1 MB, an invariant); the run service
  applies the live setting with `assertWorkspaceContextWithinLimit` before anything is read, reserved or written, and
  answers `413 RUNTIME_WORKSPACE_CONTEXT_TOO_LARGE`. Bytes are counted in UTF-8. It counts in the token estimate of the
  start admission. It is stored on the first user message under `metadata.workspaceContext`, never in `content`.
- `researchMode`, `researchProviderId`: the schemas of the ordinary send. A named mode needs the plan's
  `allowResearchMode` and the research permission; AUTO on a plan without research becomes NONE; Deep research is a
  separate paid job and is refused with `400 RUNTIME_RESEARCH_MODE_UNSUPPORTED`. The gated choice is stored under the
  keys the ordinary send uses. The agent loop does not run research for a turn yet: the choice is stored only.
- `routingMode`: `MANUAL_MODEL` pins the given provider and model; any other mode needs the AUTO sentinel and lets
  routing choose. A request that says both is refused with `400 RUNTIME_ROUTING_MODE_CONFLICT` (the ordinary send
  downgrades quietly; a run is admitted for one model, so it must not run another).
- `clientIntent`: stored as the ordinary send stores it.
- `readOnly`: stored as `metadata.readOnly = true`. The loop reads it at every turn and refuses every model tool request
  whose definition has any risk class other than `inspect` and `database-read` (`runtime-v2-read-only.utility.ts`, one
  choke point in `callWithRepair`, so first turn, continuations, repairs and corrections are all covered). The model is
  told once and asked again; a second refusal ends the run with `403 RUNTIME_READ_ONLY_REFUSED`. A missing first
  message, metadata that is not an object, or any odd flag value is read as read-only. The flag can only narrow what a run does.

In the loop the context is **untrusted data**: fenced in `<workspace_context trust="untrusted">` after a platform sentence
that says so, every spelling of the tag defanged and hostile characters removed (the web source fence's sanitiser). It
is counted in the history budget like an attachment (`ThreadSettings.reservedPromptTokens`), and cut with a visible note
inside the fence to at most half of the input room when it does not fit the model window.

## Options not taken

- **The binding in Redis.** It needs a change to the run scripts and their fakes for little gain; the first message is
  written together with the run and read at every turn.
- **A static zod limit.** The limit is a setting (rule 76), so only the invariant ceiling is in the schema.

## Consequences

- The context is stored with the message (up to 1 MB) and comes back with the message list, as research bundles do.
- A tool definition that mixes a read with a write is refused whole on a read-only run; clients offer read tools in
  their own definitions.
- The foundation descriptor announces the fields (agent-service, part D of the same change).
