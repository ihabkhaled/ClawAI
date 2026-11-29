# ADR-235: Organizations restrict plugin marketplaces with a validated allowlist

Status: Accepted (owner decision, 2026-11-28; coding-agent parity row F081). Builds on the F081 field that agent-service
has served since 2026-10-01 (`OrganizationPolicy.allowedPluginMarketplaces`, migration
`20261001090000_add_org_policy_plugin_marketplaces`).

## Context

- An organization wants its members to install plugins only from marketplaces it trusts. The VS Code extension already
  narrows to an organization allowlist and verifies plugin signatures (`apps/claw-coding-agent/src/core/plugin-marketplace-policy.ts`,
  `plugin-marketplace.ts`, `plugin-git-marketplace.ts`). It reads `organizationPolicy.allowedPluginMarketplaces` from
  `GET agent/organizations/policy/effective` and can only narrow: a project may restrict further, never add.
- The backend half shipped on 2026-10-01 with the weakest possible check: any list of 1 to 2048 character strings, up to
  100 of them, stored as written. Nothing stopped `http://` (the extension refuses plain http, so the entry could never
  match), a typo, a credential in a URL (every member receives the policy), an invisible bidi character that makes a
  reviewer misread an entry, or repeats. Two organizations that spelled one marketplace with and without a trailing
  slash intersected to nothing, although the extension treats the two as equal.
- The owner approved closing this properly on 2026-11-28: the field is served, validated to the exact format the
  extension matches, and settable only by the roles that can already change the organization policy.

## Decision

1. **Where it lives.** The nullable JSON column `organization_policies.allowedPluginMarketplaces` stays. No new table and
   no new migration: the field is one more guardrail of the existing policy row, written by the existing
   `PUT agent/organizations/:id/policy` and read through `GET .../:id/policy` (any member) and
   `GET agent/organizations/policy/effective` (the caller's own organizations, intersected).
2. **Semantics, matching the extension.** `null` or absent in the request means no opinion: the column is NULL and the
   field is omitted from the response (the extension reads absent and null as no restriction). `[]` means no marketplace is
   allowed (`marketplaceAllowed` in the extension: "an organization that wrote `[]` meant none"). A stored value that is not
   a string array is served as `[]`, so an unreadable restriction still restricts. A PUT replaces the whole policy, so an
   absent key clears the field, as for every other guardrail.
3. **Entry format.** Only forms the extension's `marketplaceLocation` can resolve, so an entry is never a form the client
   cannot use, and stricter than it where an entry would be unsafe in a shared policy. Accepted: `https://host/...`; `git+https://host/repo.git#ref` (no credentials, no query, ref matches the extension's
   `GIT_REF_PATTERN`, no `..`, not `.lock`); or an absolute folder (`/opt/x`, `C:\x`, `C:/x`). Refused: `http`, `ftp`,
   `file`, `javascript`, `data`, `git+ssh`, relative paths, UNC shares, a filesystem root (`/`, `C:\`) because that would allow
   every marketplace on the machine, any `..` segment, credentials in a URL, characters RFC 3986 excludes (`<>"` backtick
   `{}|^`), whitespace in a URL, a backslash in a URL (so `https://trusted.example\@evil.example` cannot read as the first
   host), a host that is not a name or an IPv6 literal (`https://../` parses, but is no address), and any control or
   invisible formatting character (`\p{Cc}`, `\p{Cf}`, line separators). Matching in the extension is exact and
   case-sensitive, so the service does not lowercase or rewrite anything else.
4. **Stored normalized and unique.** Each entry is trimmed and loses trailing `/` and `\`, which is exactly the
   extension's comparison form, so the stored value is equivalent for the client. Repeats (after normalizing) collapse to
   the first spelling. A folder whose normalized form changes again (`/ /`) is refused, so the stored entry always means
   what was validated. The cross-organization intersection compares in the same normalized form, so `https://m.example/`
   and `https://m.example` agree.
5. **Bounds, written once.** At most 20 entries of at most 512 characters. The count is checked before de-duplication, so a
   flood of repeats is refused. The extension parses up to 100 entries of 2048 characters; the service is stricter, never
   looser, so everything it stores parses on the client. The tighter bound exists because the service keeps Express's
   100 kB JSON limit: 20 x 512 x 6 bytes (`\uXXXX` escapes) is 61,440 bytes, where 100 x 2048 could not be sent at all
   ([rules/11](../../rules/11-dtos-and-validation.md) item 8). A spec ties the numbers to the limit.
6. **Who.** Unchanged: `OrganizationAccessService.requireAdministrator` (OWNER or ADMIN) on write; any member may read the
   organization's own policy; a non-member, a platform ADMIN included, gets 404. The effective endpoint names no
   organization and returns the intersection of the caller's own memberships only.
7. **Contract test.** `__fixtures__/extension-organization-policy.contract.ts` now carries verbatim copies of the
   extension's list schema, normalization, `marketplaceAllowed` and `marketplaceLocation`. Specs prove that every entry the
   service accepts resolves to a location in the extension (including 5,000 seeded random strings), and that the served
   JSON passes the extension's strict transport schema.

## Alternatives

- **A new `organization_marketplaces` table.** Rejected: one short list per organization, always read with the policy
  row, never queried on its own. A table adds a join to the hot effective-policy read for no query it would serve.
- **Allow `https://` only.** Rejected: the extension supports `git+https` catalogs and local folders (a company can
  distribute a managed folder), and an allowlist that cannot name a marketplace the client can use forces the
  organization to allow none or everything. The list only ever narrows, so a folder entry grants nothing by itself.
- **Reject duplicates with a 400.** Rejected: a repeat is harmless and de-duplication is idempotent for an admin UI that
  re-sends its list. The bound still applies before de-duplication.
- **Lowercase hosts or resolve `..` for the admin.** Rejected: the extension compares exact strings; any rewrite the
  extension does not also do makes the stored entry match a different source than the one the admin typed.
- **Keep the client's 100 x 2048 bound.** Rejected: not sendable through the service's JSON limit (see decision 5).
- **Treat `[]` as no opinion.** Rejected: the extension reads `[]` as none allowed, and a server that disagreed would turn
  a restriction into no restriction.
- **Resolve and fetch marketplace URLs on the server to check they exist.** Rejected: the server never needs to reach the
  marketplace, and doing so would add an SSRF surface (see Security) for no benefit.

## Security

| Threat                                                                   | Control and test                                                                                                                                                |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A member widens or sets the list                                         | `requireAdministrator`; service and controller specs: MEMBER 403, outsider 404, nothing written                                                                 |
| IDOR: an admin of org A writes org B                                     | Same guard; controller spec: admin of A against B is 404, a plain member of B is 403, an unknown id is 404                                                      |
| Mass assignment (`organizationId`, `id`, other policy keys)              | The body schema is `.strict()`; DTO and controller specs refuse the extra key                                                                                   |
| Oversized payload                                                        | 20 entries x 512 characters, checked before de-duplication; a spec ties the worst case to the 100 kB JSON limit                                                 |
| SSRF through a marketplace URL                                           | The service never fetches or resolves an entry; it only stores a string. Fetching happens on the member's machine, and only for a marketplace the member added  |
| Credential in a URL reaching every member                                | `user:pw@` refused in `https` and `git+https`; no query allowed in a git URL                                                                                    |
| Look-alike or hidden entries (bidi override, zero-width, backslash host) | Control and invisible characters, whitespace and backslashes refused in URLs; `..` refused in folders                                                           |
| Injection (shell, markup, template strings)                              | Not a vector here (stored data; the client clones with an argv array and `--`, no shell), but refused anyway where syntax forbids it; table in the utility spec |
| Prototype pollution through the body                                     | `JSON.parse` keeps `__proto__` as an own key, so `.strict()` refuses the body; spec asserts the refusal and that `Object.prototype` is untouched                |
| A forged or tampered policy response                                     | Out of scope here: the policy is unsigned and every field only narrows, so a forged policy can only refuse work (extension `organizationPolicySchema` comment)  |
| Reading one organization's list from another (cross-organization leak)   | The effective response omits ids and names; an intersection never shows an organization's entry the caller's other organizations do not also name               |
| A body that stalls the event loop (backtracking pattern, before authz)   | Found and fixed while building this: see below. Specs at the schema, the normalizer and over HTTP bound the time                                                |

**Event-loop stall found during the pass.** The body pipe runs before the organization role check, so any signed-in user
naming any organization id reaches this validation. Zod runs a `superRefine` even after `.max()` has failed, and the
first version stripped trailing separators with the extension's pattern `[\\/]+$`, which backtracks quadratically: one
entry of 90,000 separators took 5.8 s through the schema (100,000 took 3.2 s in the bare pattern). Two fixes: the
normalizer strips characters in a linear loop (it also runs on stored rows during the intersection), and no check runs on
an entry the length cap has refused. After the fix the same entry takes under 1 ms. Never reintroduce an unanchored
`+$` pattern on request data here.

## Consequences

- **Existing rows are untouched.** No migration and no re-validation on read: a stored list is served as stored (the
  2026-10-01 migration added the column as NULL; production rows were not inspected for what was written since). One
  read-side change: a member of two organizations whose lists spell a marketplace with and without a trailing slash or
  surrounding space now gets that marketplace, which is what the extension would match, instead of losing it.
- **A re-save of an old, invalid list fails.** Because a PUT replaces the whole policy, an administrator who re-saves a
  policy whose stored list holds an entry the new rules refuse (for example an `http://` entry written before this change)
  gets a 400 naming the entry and the rule (`allowedPluginMarketplaces.<index>`, code `PLUGIN_MARKETPLACE_*`) and must fix
  that entry first. This is intended: an unsupported source could never be installed from, and an entry with a credential,
  a `..` segment or a filesystem root does not belong in a policy.
- **The 20-entry cap is a ceiling for the service, not the extension.** Raising it needs the JSON body limit raised first.
- **Case and host spelling are the administrator's responsibility.** `https://M.example` and `https://m.example` are
  different entries, as they are for the extension.
- This change adds no admin UI and no new route. A frontend control for the list is a separate change.
- Operators see a rejected save as a 400 `Validation failed` with `errors["allowedPluginMarketplaces.N"]` set to one of
  `PLUGIN_MARKETPLACE_EMPTY`, `_HIDDEN_CHARACTERS`, `_UNSUPPORTED_SCHEME`, `_URL_INVALID`, `_URL_HAS_CREDENTIALS`,
  `_GIT_URL_HAS_QUERY`, `_GIT_REF_INVALID`, `_FOLDER_INVALID`.

Guide: [service-guide-agent.md](../04-backend/service-guide-agent.md) (Organization guardrails).
Related: [ADR-230](adr-230-security-rate-limits-fail-closed.md) (same fail-closed stance for security controls).
