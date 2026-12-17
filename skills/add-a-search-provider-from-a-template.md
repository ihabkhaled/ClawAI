# Add a search provider from a template (admin path)

Use when an administrator needs a new search source and a vendor template already exists. For a vendor with no template,
write the mapping first (the generic adapter skill, `add-a-search-provider.md`, once it has landed).

1. A template is a row in `search_provider_templates` (seeded by `seeds/search-provider-template.seed.ts`, inserted by slug, an
   admin-changed system template is never overwritten). `GET /research/search-provider-templates` lists them.
2. `POST /research/search-providers/from-template` with `templateId`, `name`, optional `apiKey`, `engineId`, `overrides`. The row
   is created off until it has a key (or the template needs none). Names are unique: a clash answers 409.
3. One vendor, many rows: `POST /research/search-providers/vendor-key` with `vendor` and `apiKey` fills every live row of that
   vendor and replies with a count. `enableDefaults` also turns the default engines on.
4. `POST :id/duplicate` copies a row and its key on the server (the key never reaches the browser).
5. `POST :id/archive` renames the row to `<name> (archived <date> <id>)`, turns it off and drops the key, so the name is free
   again and run history stays. `GET :id/usage` tells what else uses it. `DELETE` does the same.
6. A vendor that says "out of credit" sets `creditExhaustedAt`; the row is skipped, one audit event (HIGH) is raised, other
   providers keep answering. `POST :id/clear-credit` clears it.
7. Every route is admin only. The chat composer reads `GET search-providers/choices` (id, name, kind only).
8. A key is write-only: never in a reply, log, error or audit entry. Tests: `search-provider-routes.spec.ts` checks every reply.
9. A new vendor template: add the seed, add a made-up reply to `seeds/__tests__/vendor-reply.fixtures.ts` in the vendor's real
   shape, and check the field names against the vendor's public documentation, never from memory.

10. The screen: `ResearchProviderTemplateToolbar` and `ResearchProviderRowActions` (frontend). Try shows the fixed sentence and the first 3 results (`POST :id/try`).
