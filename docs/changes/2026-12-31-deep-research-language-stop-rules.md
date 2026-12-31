# Deep research: every language gets a first search, and the report says why one is missing

Date: 2026-12-31. Services: research-service, chat-service.

## Before

- A run of searches with nothing new could end a job as saturated while a planned language still waited to be asked.
- research-service recorded what happened per language; chat-service dropped it, so no report said it.

## Now

- Saturation applies only once every planned language had a search, or has none left.
- The last line of the report names the languages with no relevant result, with a failed search and never searched,
  in the 13 report languages. A failed search is never shown as "nothing found".

## Why

Partial coverage is fine; hiding it is not.

## Rollback

Revert the commit. No schema, setting or stored data changes.

## Left open

No choice of research languages or date range yet. No count of new independent sites or conflicts in the stop rule.
The new words are not checked by native speakers. No live job or browser run.
