# Known Pitfalls

Recurring traps that have bitten this codebase more than once. Each is abstracted
from a real incident so the lesson transfers beyond the specific symptom. See
[README](README.md) for entry format.

### A reviewer cannot arbitrate candidates it never sees (2026-10-25)

**What happened.** A Thread review run treated author draft-hash unanimity as a
precondition for invoking the Judge. The production review therefore failed after
repeated rounds with “The models could not agree on an answer.” Separate chat
screenshots showed a green verified badge beside “Judge unavailable,” research
answers that alternated between finding and not finding the same GitHub project,
and a saved “How I worked on this” log with 181 crawl steps.

**The durable lesson.** Consensus is useful as a preference signal; an
independent Judge is the arbitration step. An unavailable Judge is not a pass.
Evidence scope and saved narration must reflect what was actually fetched and
persisted.

**How to apply.** Let authors vote for candidate drafts, report their plurality
percentage, and give the Judge the candidates in the same round. Keep independent
Judge, Critic, citation and safety gates. Checkpoint each role result before a
retry. Keep per-page crawl ticks live, bound GitHub repository crawls to the
requested repository path, and label Judge unavailability as a warning.

**Related.** [ADR-190](../docs/13-adr/adr-190-thread-author-preferences-are-arbitrated-by-the-judge.md),
[ADR-191](../docs/13-adr/adr-191-unavailable-judge-results-are-never-verified.md),
[ADR-192](../docs/13-adr/adr-192-github-repository-crawls-stay-inside-the-requested-repository.md),
[Thread generation runbook](../skills/debug-a-failed-thread-generation.md),
[research rule](../rules/50-agentic-research-loop-and-narration.md).

---

### SSE endpoints crash when a logger writes headers after the stream opens (2026-07-24, from earlier SSE work)

**What happened.** Server-Sent-Events routes crashed with `Cannot set headers
after they are sent to the client`. The cause was request logging middleware
(`pino-http` `autoLogging`) and a logging interceptor calling
`response.setHeader()` _after_ the SSE response had already begun streaming.

**The durable lesson.** Any long-lived streaming response is fundamentally
incompatible with middleware that assumes a single request→response→headers
lifecycle. The framework's default logging, rate-limiting, and error-filtering all
assume they can still touch headers late; a stream has already committed them.

**How to apply.**

- Mark streaming controllers to skip request logging (`@SkipLogging()`) and skip
  throttling (`@SkipThrottle()`).
- Exclude stream URLs from `autoLogging` in `app.module.ts`
  (`ignore: (req) => req.url?.includes('/stream/') ?? false`).
- The global exception filter MUST check `response.headersSent` before writing an
  error body.
- In nginx, streaming locations MUST set `proxy_buffering off`, `proxy_cache off`,
  `proxy_http_version 1.1`, `Connection ""`, and a long `proxy_read_timeout`. Put
  the stream location block _before_ the generic service location.

**Related.** Root `CLAUDE.md` → "SSE Streaming" gotchas; SDLC Phase 4.

---

### On total downstream failure you MUST persist a terminal record, or the client polls forever (2026-07-24, from earlier chat work)

**What happened.** When every LLM provider in the fallback chain failed, the
backend threw and stored nothing. The frontend's poll loop waited for an ASSISTANT
message that never arrived, so "AI is thinking…" spun indefinitely.

**The durable lesson.** A poll/wait loop's exit condition is a piece of data that
_must exist on the failure path too_. If the only thing that satisfies the loop is
a success record, failure becomes an infinite wait. Error is a first-class outcome
that needs a first-class record.

**How to apply.**

- On terminal failure, write a real record the poller already recognizes (e.g. an
  ASSISTANT message with `metadata.error = true`) _before_ re-throwing.
- Emit the fast-path signal (SSE error event) too, but never rely on it alone — the
  persisted record is the fallback the poller can always find.
- Give every poll loop a hard max (bounded attempts) as a final safety net.
- Wrap the failure-path persistence in its own try/catch so a secondary error
  can't swallow the primary one.

**Related.** `CLAUDE.md` → "Fallback & Error Handling"; SDLC Phase 5;
[rabbitmq-lessons](rabbitmq-lessons.md).

---

### `EventSource` cannot authenticate — use `fetch` + `ReadableStream` for authed streams (2026-07-24, from earlier SSE work)

**What happened.** Authenticated SSE could not send a bearer token because the
browser `EventSource` API cannot set request headers. The workaround of putting the
JWT in a URL query param leaks the token into server logs, browser history, and the
`Referer` header.

**The durable lesson.** Convenience streaming APIs that hide the request often hide
the ability to authenticate it. Never smuggle credentials into a URL to work around
an API's limitation — the URL is the least private part of an HTTP request.

**How to apply.** Consume authed streams with `fetch()` + `Authorization: Bearer`

- a `ReadableStream` reader (see the frontend `sse.utility.ts` pattern). Keep tokens
  in headers only. The REST token-refresh interceptor does NOT cover raw stream
  connections — handle 401 on the stream explicitly.

**Related.** `CLAUDE.md` → "Authentication" gotchas; [authentication-lessons](authentication-lessons.md).

---

### The i18n schema type and the locale files are one atomic change (2026-07-24, recurring since 2026-05-10)

**What happened.** New translation keys were added to locale files without updating
the `TranslationDictionary` schema type (`i18n.types.ts`), or vice-versa. The next
`typecheck` failed for everyone because the locale files became provably wrong at
the type level. Separately, English strings were copied verbatim into non-English
locales as placeholders, shipping an English UI to German/Arabic users (caught by an
audit script, not by typecheck — 1131 such entries in one sweep).

**The durable lesson.** A schema and its instances are a single unit of change; a
type that isn't updated with its data is a latent build break. And a placeholder in
the wrong human language is a shipped defect, not a TODO — no compiler catches it.

**How to apply.**

- Add a new key to `en.ts`, the schema type, and all 8 other locales **in the same
  commit**, with real native translations (loanwords allowed only when genuinely
  identical in the target language).
- Run the untranslated-audit script before committing.
- Spot-check one non-English locale (e.g. `de`, `ar`) in the browser after adding
  keys.

**Related.** `CLAUDE.md` → i18n rules; [frontend-patterns](frontend-patterns.md);
[documentation-lessons](documentation-lessons.md).

---

### `t()` is not type-safe against the dictionary — a wrong key renders raw to the user (2026-07-24, from 2026-05-10 incident)

**What happened.** Entire admin pages rendered raw strings like
`admin.policies.title` because the frontend called keys under `admin.*` while the
dictionary declared them under `adminAutomation.*`. `t()`'s first parameter is plain
`string`, not `keyof TranslationDictionary`, so typecheck, lint, and tests were all
green. Only a browser visit caught it.

**The durable lesson.** A stringly-typed lookup gives zero compile-time protection.
Green gates are necessary, not sufficient — anything the type system can't see needs
a human eye or a runtime assertion.

**How to apply.** When you add a `t('a.b.c')` call, immediately verify the exact key
chain exists in the dictionary. Visually spot-check the page. Long term, make `t()`
generic over the dictionary so unknown keys become type errors.

**Related.** `CLAUDE.md` → "`t()` is NOT type-safe"; [frontend-patterns](frontend-patterns.md).

---

### Frontend type field names MUST mirror backend DTO/Prisma names verbatim (2026-07-24, from WebhookDelivery bug 2026-05-10)

**What happened.** A frontend type renamed the backend's `createdAt` field to
`receivedAt`. Date rendering silently broke because `new Date(undefined)` is
`Invalid Date`. Typecheck stayed green — the FE type was internally consistent, just
disconnected from the wire shape.

**The durable lesson.** At a service boundary, the field name _is_ the contract. A
"nicer" local name silently drops data because the wire payload never had it. Type
consistency within one side proves nothing about cross-boundary correctness.

**How to apply.** FE types mirror BE DTO/Prisma field names exactly. If you want a
friendlier label, rename only the UI string, never the type field. When a BE
`.strict()` Zod schema is involved, the FE filter type must be the exact accepted-key
set, not a superset — a stray field 400s the whole request.

**Related.** `CLAUDE.md` → Frontend Key Rules; [backend-patterns](backend-patterns.md);
[testing/contract-testing-standard](../testing/contract-testing-standard.md).

---

### `localeCompare` and other locale-sensitive APIs are non-deterministic across environments (2026-07-24)

**What happened.** Sorting and string comparison via `String.prototype.localeCompare`
(and `toLocaleLowerCase`, `Intl.Collator` with default locale) produced different
orderings depending on the host's ICU/locale configuration. Tests passed on one
machine and failed in CI/containers whose default locale differed.

**The durable lesson.** Any API whose behavior depends on ambient locale is a hidden
environment dependency. Determinism requires pinning the locale explicitly, or using
a locale-independent comparison for machine-facing ordering.

**How to apply.** For user-facing display sort, pass an explicit locale
(`localeCompare(b, 'en')` or a fixed `Intl.Collator('en')`). For stable
machine ordering (query keys, cache keys, canonical IDs), use byte/codepoint
comparison, not locale collation. Never rely on the host default locale in code
that must be deterministic across dev, CI, and containers.

**Related.** [testing/flaky-test-policy](../testing/flaky-test-policy.md);
[deployment-lessons](deployment-lessons.md).

---

### Not every service has a shared port/name constant — verify before assuming (2026-07-24)

**What happened.** Code assumed every service exposed a constant in
`shared-constants`, but `client-logs` and `server-logs` were referenced without a
dedicated port constant, so a lookup returned undefined.

**The durable lesson.** "There's a constant for everything" is an assumption, not a
guarantee. Missing-by-omission is a real state; guard for it instead of trusting the
happy shape.

**How to apply.** Before referencing a `shared-constants` entry, confirm it exists.
When adding a service, add its port and name constants as part of the same change
(the 18-item infra checklist). Prefer a typed lookup that fails loudly on a missing
key over silent `undefined`.

**Related.** `CLAUDE.md` → shared-constants rule; [deployment-lessons](deployment-lessons.md).

### A secret scan must read what git knows, with a gitleaks new enough for the config (2026-11-28)

**What happened.** The first working-tree secret scan ran `gitleaks dir .`. It took over four minutes and reported
8,489 findings, every one in a git-ignored place (build caches, nested worktrees, the coding-agent submodule's test
profile). Scanning only the files git tracks or would add took 13 seconds. Separately, the locally installed gitleaks
(8.24.3) silently ignored every `[[allowlists]]` block in `.gitleaks.toml` (added in 8.25.0) and reported 100 test
fixtures as secrets, while CI's pinned 8.30.1 reported none. The whole-history scan needed a reviewed list of 69
historical findings (the retired admin password in 43 commits, a public client id), because history cannot be rewritten.

**The durable lesson.** A scan is only as good as what it is pointed at and the version that reads its config. A noisy
scan gets ignored, and an old binary fails silently, so a green or red result means nothing until both are pinned.

**How to apply.** Scan `git ls-files -co --exclude-standard`, never the directory. Check the scanner's version against
the config's needs before trusting a result, and say SKIPPED when it is too old. Record reviewed historical findings as
commit-specific fingerprints (`tools/security/.gitleaksignore`), never as a wider allowlist.

**Related.** [rules/69](../rules/69-security-pass-on-every-change.md),
[skills/secure-every-change](../skills/secure-every-change.md), `tools/security/scan-lib.mjs`.

### Two versions of one library in a process can share a global (2026-12-22)

**What happened.** file-service gained a check that reopens finished PDFs. It loads a newer pdf.js than the upload reader.
Both write their worker to the same global, so after the first check every PDF upload became unreadable, and in the other
order the check failed. Each part passed its own tests.

**The durable lesson.** Separate `node_modules` folders do not isolate a library that writes to `globalThis`. Load order then
becomes behaviour.

**How to apply.** When a process gets a second copy of a library, search it for `globalThis` writes and test both orders in one
process. In file-service load pdf.js only through `readyPdfReaders`.

**Related.** `two-pdf-readers.spec.ts` in claw-file-service.

### An honest answer the caller cannot parse looks like an outage (2026-12-22)

**What happened.** The conversion worker answered with a reason, but a column title was longer than the caller's schema allowed, or
the header was over a 64 KB cap. The caller dropped the reply and told the user the engine was unavailable.

**The durable lesson.** A strict reply check turns any overlong text into a false outage, and the real reason is lost.

**How to apply.** The sender shortens free text (names, titles) to the contract's limits before it answers. Test the contract with the
longest legal values, and log a reply that fails the check as a contract error, not as an outage.

**Related.** [ADR-317](../docs/13-adr/adr-317-file-service-is-the-only-caller-of-an-isolated-conversion-worker.md);
`packages/shared-convert`.

### Windows and shared-folder traps that cost hours (2026-08 to 2026-12)

- **The git hooks stash the whole folder while they run,** so another session's commit can seem to erase your edits. Look at
  `git stash list` and restore only your own paths; never pop it. Before a commit in a shared folder, save a copy of the other session's files.
- **A failed hook can leave the index half reset or generated files unmerged.** Check `git diff --cached --name-only`, restore generated
  files from `HEAD`, then stage explicit paths again.
- **A lowercase drive letter breaks the frontend tests** with many "Invalid Chai property" failures. Run from the uppercase path.
- **`npm install` in a nested worktree can point the main folder's `node_modules/@claw/*` links into it.** When a test contradicts its
  source, run `readlink node_modules/@claw/*` first.
- **Never force-remove a worktree that holds links into the main folder:** Windows follows them and deletes the targets. Remove the links
  first, then check that `git ls-files -d` is empty.
- **Local containers mount `apps/*/src`.** Stop them before a large commit: the hook's stash triggers rebuilds, and a half-written
  `src/generated/prisma` then breaks the typecheck. Delete that folder and generate again.
- **Git Bash and Python read `/tmp` as different folders,** and long inline scripts lose quotes and backslashes. Write the script to a file
  with a full path and read the result back.
- **ADR numbers collide between sessions.** Look at `docs/13-adr` right before the push and renumber only your own.

**Related.** [rules/77](../rules/77-work-lands-in-small-slices.md) item 1.

## A model that writes tool calls as text was probably never offered tools (2026-12-24)

- **Symptom.** Agent runs on OpenRouter ended with vendor markup or an empty reply, and the models were blamed.
- **Cause.** The vendor was missing from the provider table, so no native tools were sent. The log said so on every call.
- **Lesson.** Before translating or repairing a model's output, read what the request carried: `grep 'no known native tool surface'`.
- **Related.** [chat guide, native tool calling](../docs/04-backend/service-guide-chat.md).

## An agent that reads the same files again and again has too little memory (2026-12-24)

- **Symptom.** 140 tool calls, the same four files opened about 20 times each, no file changed, the spending cap reached.
- **Cause.** The model's window was unknown to routing-service, so each prompt was cut to about 24,000 tokens.
- **Lesson.** Before blaming the model, read `truncateToTokenBudget` and `no routing row` in the chat-service log.
- **Related.** [ADR-086 addendum](../docs/13-adr/adr-086-conversational-context-composer.md).

## Never add a key to an answer that released clients parse strictly (2026-12-24)

- **Symptom.** Installed coding agents fell back to the old chat engine and said the server is out of date.
- **Cause.** The runtime protocol answer gained `startFields`; the extension rejects the whole answer on one unknown key.
- **Lesson.** Released clients cannot be changed. Send a new key only to a client that asks for it, and test the exact answer
  against the last released parser, not only against the new one.
- **Related.** [agent guide, runtime protocol answer](../docs/04-backend/service-guide-agent.md).

## A price guess for an unknown model took the dearest row, which was an image model (2026-12-24)

- **Symptom.** A chat model with no price row was priced at $2 in / $120 out per million, ten times the provider's Pro output rate.
- **Cause.** The guess took the dearest token-priced row of the provider. Image models bill per token too, so one won.
- **Lesson.** "Has a token rate" does not mean "is a text model". Filter by what the model produces, and check the guess
  for every provider against the real price table, not only the filter.
- **Related.** [routing guide](../docs/04-backend/service-guide-routing.md).

## Two queue tests failed only in a long-lived container (2026-12-24)

- **Symptom.** `slice-queue.test.mjs` waited for ended processes to disappear and failed, although the code was right.
- **Cause.** The container's first process was `sleep`, which never collects ended child processes, so they stay in the
  process list as zombies and look alive.
- **Lesson.** Run the hooks under an init, for example `docker exec -i <container> tini -s -- bash <script>`, or start the
  container with `--init`.

## A tool fix in the agent lane does not reach chat by itself (2026-12-24)

- **Symptom.** OpenRouter models in chat were offered no platform tools, although agent runs on the same models were.
- **Cause.** `nativeToolsProven` was set only where the agent lane builds its options.
- **Lesson.** A capability read in one lane belongs where every surface passes (`routeProviderCall`, rule 59). Input
  tokens far below a turn with tools are the quick tell.
- **Related.** [platform tools guide](../docs/04-backend/service-guide-chat-platform-tools.md).

## A model's claim of a change is not evidence, and a prompt line is not a fix (2026-12-24)

- **Symptom.** Answers reported a commit or an issue, with a made-up address, and no tool had run.
- **Cause.** The model copied the shape of an earlier success in the thread.
- **Lesson.** State what happened from the server's own tool records (`platformNoChange`), never by matching the words
  of the answer, which fails in most languages.
- **Related.** [platform tools guide](../docs/04-backend/service-guide-chat-platform-tools.md).

## A test passed on every machine except GitHub, because of its environment (2026-12-24)

- **Symptom.** Two new `httpRequest` specs passed in the main folder and in the hook container, and failed on GitHub with
  "refusing a host this service does not call". The release behind them was blocked.
- **Cause.** The request guard allows every host when no `*_SERVICE_URL` is set, and only the named ones when any is.
  GitHub sets some for every test job.
- **Lesson.** A spec that calls `httpRequest` passes `allowedHosts` itself. Before a push, run the tests with the same
  service addresses that `ci.yml` sets.
- **Related.** `packages/shared-utilities/src/http-client/request-url.utility.ts`.

## A push to main cancels the CI run before it, and the release is lost (2026-12-24)

- **Symptom.** Three pushes to `main` in a row got no release of their own. Their changes shipped only with the next
  push whose CI run was green.
- **Cause.** `ci.yml` cancels the running run of the same branch (`cancel-in-progress`), and `release.yml` starts only
  after a `CI` run that ended green.
- **Lesson.** Before a push to `main`, wait until the CI run of the newest commit there has ended (about 7 to 10
  minutes).
- **Related.** [CI pipeline](../docs/08-runtime-devops/ci-cd-pipeline.md).

## A test of a "refuses outside a container" guard cannot run in a container (2026-12-24)

- **Symptom.** A spec expected the self-healing program to refuse to start on a normal computer. Run inside a container,
  the guard lets the program start, so the refusal cannot be seen.
- **Cause.** The guard looks for `/.dockerenv`, and the hooks are sometimes run inside a container.
- **Lesson.** Skip that one case when `/.dockerenv` exists, and give the reason as the skip message. It still runs
  wherever the tests run outside a container. Never weaken the guard for a test.
- **Related.** `tools/healing/__tests__/heal-rules.test.mjs`.

## A container with no route puts IPv6 first, so a reader that pins one address fails (2026-12-25)

- **Symptom.** The crawl4ai sidecar was healthy and opened IPv4-only sites, and failed every site that also has an
  IPv6 address with `ERR_TUNNEL_CONNECTION_FAILED`. Nothing alerted: the fetch chain moved on to the next reader.
- **Cause.** Its network is internal (no route, IPv4 or IPv6). glibc then cannot tell which addresses work and keeps
  IPv6 first. crawl4ai pins the first address and asks `scraper-egress` to connect to it; nothing there reaches IPv6.
  It dates from the network isolation, not from an image upgrade: 0.9.4 and 0.9.6 pin the same way.
- **Lesson.** A health check says the sidecar listens, not that it reads a page. After a network or image change, fetch
  one dual-stack page through each reader. A local Docker often gets no IPv6 answers at all, so give the proxy a public
  resolver (`--dns`) to reproduce it.
- **Related.** `infra/crawl4ai/gai.conf`, `tools/__tests__/crawl4ai-ipv4-first.test.mjs`.

## A service that cannot start passes typecheck, unit tests and CI (2026-12-25)

- **Symptom.** A release was rolled back: agent-service stopped at boot with "Nest can't resolve dependencies of the
  PermissionGuard".
- **Cause.** A new settings module used the guard, and the app never registered `EntitlementsModule`. No check built
  the whole `AppModule` or started the image.
- **Lesson.** After a change to a Nest module, guard, provider or shared package, keep the service's `app-di` spec and
  run `node tools/qa/start-service-image.mjs <service>` before the push (rule 44 section 7). While writing that script:
  `rabbitmq-diagnostics` run as root before the broker is up breaks its cookie, so probe the port instead.
- **Related.** `tools/qa/start-service-image.mjs`, `apps/claw-agent-service/src/app/__tests__/app-di.spec.ts`.

## A response cleaner drops the field you just added (2026-12-28)

- **What happened.** The alert detail never showed the caught query or the source timeline: the client's cleaner kept neither field.
- **Lesson.** After adding a response field, follow it through every normaliser to the screen, with a test on the normaliser.
- **Related.** [watchdog explorer UI](../docs/05-frontend/watchdog-explorer-ui.md).

## A commit can carry the docs and leave the code behind (2026-12-28)

- **What happened.** A device-block commit held only the migration and the QA record; the next commit added the code.
- **Lesson.** Read `git show --stat HEAD` after every commit. No gate notices code that was never staged.
- **Related.** [rule 23](../rules/23-git-commits-hooks-and-release-gates.md).

## CI exports other service URLs, so a host allowlist test fails only there (2026-12-29)

- **What happened.** Six client tests answered "service-unreachable" in CI only: exported `*_SERVICE_URL` variables made the allowlist non-empty.
- **Lesson.** A test of an allowlisted internal call stubs the same environment variable production sets.
- **Related.** `apps/claw-security-watchdog/src/evidence/__tests__/server-logs-window.client.spec.ts`.

## A shared row limit lets one noisy source push out the others (2026-12-28)

- **What happened.** A burst from one service could fill the log window and drop the other services' evidence.
- **Lesson.** A limit shared by several sources is split fairly between them.
- **Related.** [server logs guide](../docs/04-backend/service-guide-server-logs.md).

## A helper given the composed prompt reads the wrong end of it (2026-12-29)

- **What happened.** The request helper got the composed prompt cut from the start, so the user's request was cut away; its call also ran on after the wait.
- **Lesson.** A helper gets what the user typed, or the end of the prompt, and its call is aborted when the wait ends.
- **Related.** [ADR-334](../docs/13-adr/adr-334-a-coding-runs-first-turn-gets-request-notes.md).

## An answer stopped by the length limit is not finished (2026-12-29)

- **What happened.** A cut answer was saved as complete, and cut-off tool arguments failed the whole run.
- **Lesson.** Check the stop reason: continue within a fixed number of rounds, repair truncated arguments, and mark what stays cut.
- **Related.** [chat service guide](../docs/04-backend/service-guide-chat.md).

## A developer disk fills from leftovers, and Docker never gives space back (2026-12-30)

- **What happened.** The Docker disk file was 511 GB for 297 GB of data; a push container held 100 GB of old copies.
- **Lesson.** Remove temp copies in the task that made them; space returns to Windows only by compacting the disk file.
- **Related.** [rules/81](../rules/81-the-developer-disk-is-kept-clean.md).

## A step that grew longer than its lease paid twice (2026-12-31)

- **What happened.** Planning in every language became a chain of calls of about 150 s under a 122 s worker lease nobody renewed.
- **Lesson.** When a step gains a loop of slow calls, renew the lease before each one and stop paying when it is refused.
- **Related.** [change record](../docs/changes/2026-12-31-deep-research-lease-and-report-length.md).
