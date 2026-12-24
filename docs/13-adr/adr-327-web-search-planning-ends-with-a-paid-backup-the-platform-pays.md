# ADR-327: Web search planning ends with a paid backup the platform pays

- Status: Accepted
- Date: 2026-12-24

## Context

A small model decides whether a message needs the web and plans the search. Chat could reach only Ollama for that. On
2026-12-23 every Ollama Cloud model answered 429 for about 50 minutes, and live search and the thinking lines stopped for
every user.

## Decision

The administrator may end the `RESEARCH_GATE` list with a Gemini model. The list is walked in order, so Gemini is called
only when every earlier model failed. The platform pays: the call belongs to no user, touches no credit or quota, and is
recorded in auth-service's unbilled records under `platform:research-gate`, with the price of the prompt and the answer. A local-only turn never reaches it, because
only providers named as local may be called on such a turn. The harness council stays on Ollama.

## Options not taken

- **Charging the sender's credit.** A user without credit would lose web search in the very case this is for.
- **A model fixed in code.** The list is the administrator's to change (rules/71).

## Consequences

- There is no separate daily cap: the number of calls is bounded by the users' message limits.
- Models that hang instead of refusing are waited for one after another, 6 seconds each, before Gemini is asked.
