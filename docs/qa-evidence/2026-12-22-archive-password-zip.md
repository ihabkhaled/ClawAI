# QA evidence - archive-password-zip

Batch: archive-password-zip
Date: 2026-12-22
Commits: 2194a7919 52364c206 1a00e10a1
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

Tests ran in a throwaway Linux container (node:26-bookworm), because Windows Application Control blocks
native bindings on the owner machine. All content and passwords are made up.

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                                                           |
| ---- | ----------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | `npx vitest run`: file-service 161 files, 2292 passed, 7 skipped (password checks on unlocked fixtures); chat-service 548 files, 7958 passed, 9 skipped; file-generation 27 files, 257 passed; frontend filtered run 112 files, 4244 passed                                                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | `npm run typecheck` in file, chat, file-generation, frontend: no errors; `oxlint --type-aware --max-warnings 0` on changed files: 0 warnings; prettier applied. Build not run (CI)                                                                                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS    | No curl; real HTTP between the two sides instead: chat `ArchiveTurnManager` + `ArchiveOperationClient` against `FilesArchiveInternalController` + the real service on 127.0.0.1 (service token, DB/ClamAV/RabbitMQ faked, no planner model). 16 turns, results below                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | The running dev stack serves the main checkout, and its containers must not be restarted                                                                                                                                                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | No browser e2e spec for this flow; needs a running stack with this code                                                                                                                                                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | Owner check is unit-tested (another user gets 404); no live run per plan. The step is not plan-gated                                                                                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | Needs the running UI; the notice is a text block plus the existing attachment list                                                                                                                                                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS    | Live on claw-ai.co v1.323.10 through the API with made-up files and passwords, real planner: see "Live after deploy"                                                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | Open with password, give back, re-pack as ZIP or 7z (RAR refused with an offer of those two), AES-256, ZipCrypto only for Windows Explorer and flagged weak, password from an earlier message, clear wrong/missing password replies, no file claimed unless stored. Gaps listed below        |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | No new charge and no file-generation quota; The archive waits and counts are registry settings (rules/76); `tunables:check` judgement run over every changed and untracked file: 0 failures                                                                                                  |
| L11  | Regression (neighbouring features still work)                           | PASS    | Full suites of file, chat and file-generation above; `npm run knowledge:test` 1642 passed, 12 skipped, 2 failures outside this change (see Findings)                                                                                                                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | Tests: 404 for another user, scanner down refuses, scanner-refused entry left out, traversal, zip bomb, no password in replies, planner prompt or events; upload guard passed. `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. CodeQL chat-live-research partition: 0 blocking findings |
| L13  | Performance and accessibility                                           | NOT_RUN | No load or axe run. Packing runs in process and blocks the event loop while it compresses                                                                                                                                                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | `archive.*`, registry texts and group added in 13 locales; locale and registry tests passed in the frontend run. RTL not viewed                                                                                                                                                              |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS    | ADR-312, guides and CLAUDE.md files updated; CI, CodeQL, Lighthouse and Release green on bccf51fff; v1.323.10 deployed, site and health 200, 0 unhealthy containers                                                                                                                          |

## Trial matrix

33 inputs x 6 requests, opened by the real service. Inputs from system 7-Zip 26.02, Info-ZIP, gzip, bzip2, xz
and the RAR samples of the rarfile project. Outputs: ZIP, ZIP AES-256, ZIP ZipCrypto, 7z, 7z AES-256, and a
RAR request.

| Input                                                                                                             | No / wrong password                | ZIP and 7z outputs | RAR request               |
| ----------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------ | ------------------------- |
| aes.zip, zipcrypto.zip, infozip-crypto.zip, locked.7z, headers.7z, arabicpass.7z                                  | PASSWORD_REQUIRED / WRONG_PASSWORD | all 5 DELIVERED    | OUTPUT_FORMAT_UNSUPPORTED |
| rar202-comment-psw, rar3-comment-psw, rar3-comment-hpsw, rar5-psw, rar5-hpsw, rar5-psw-blake                      | PASSWORD_REQUIRED / WRONG_PASSWORD | all 5 DELIVERED    | OUTPUT_FORMAT_UNSUPPORTED |
| plain.zip, plain.7z, bundle.tar, .tar.gz, .tar.bz2, .tar.xz, .tgz, readme.txt.gz, .bz2, .xz                       | -                                  | all 5 DELIVERED    | OUTPUT_FORMAT_UNSUPPORTED |
| rar3-comment-plain, rar3-solid, rar3-subdirs, rar3-symlink-unix, rar5-blake, -solid, -subdirs, -quick-open, -dups | -                                  | all 5 DELIVERED    | OUTPUT_FORMAT_UNSUPPORTED |
| unicode.rar, unicode2.rar                                                                                         | -                                  | all 5 DELIVERED    | OUTPUT_FORMAT_UNSUPPORTED |
| rar5-evil-symlink-traversal.rar                                                                                   | -                                  | REFUSED, traversal | OUTPUT_FORMAT_UNSUPPORTED |

Independent check with system 7-Zip: 165 outputs, 135 identical to a reference extraction, every protected
output refused a wrong password. The 30 others:

- rar3-comment-hpsw, rar5-solid, rar5-subdirs: the reference tool (unar) extracted nothing.
- rar5-dups: unar does not write file copies; ours hold 9 identical files.
- rar3-subdirs: the empty folder `sub/empty` is not in the new archive; every file matches.
- rar3-symlink-unix: symlink entries come out as small text files holding the target; no link is made.
- Header checksums of the RAR outputs agree; rar5-psw stores keyed checksums, so its content was compared with
  the sibling samples.

Chat turns (L03):

| Turn                                                                                                                   | Result                                           |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| locked 7z + "extract this, the password is ..."                                                                        | DELIVERED, identical                             |
| "now make it .zip" / "export the files from the 7z and compress them in .zip" / "here is the password ..., extract it" | DELIVERED, identical                             |
| plain zip + "extract all inside and provide them in a new .zip with password (...)"                                    | DELIVERED, AES-256, identical                    |
| "make it a zip" -> wrong word -> right password                                                                        | PASSWORD_REQUIRED -> WRONG_PASSWORD -> DELIVERED |
| Arabic request with password                                                                                           | DELIVERED, identical                             |
| "now make it a rar" -> "7z"                                                                                            | OUTPUT_FORMAT_UNSUPPORTED -> DELIVERED 7z        |
| "... that opens in Windows Explorer"                                                                                   | DELIVERED, ZipCrypto                             |
| "convert it to 7z with password (...)"                                                                                 | DELIVERED, 7z AES-256                            |
| locked RAR5 (encrypted headers) + "extract all of it into a zip" -> password                                           | PASSWORD_REQUIRED -> DELIVERED, checksums match  |
| "what is inside this?"                                                                                                 | left to the model, no file made                  |

Also covered in specs: encrypted headers, Arabic password, empty archive, bomb, traversal, nested archive,
single file, scanner down.

## Live after deploy

v1.323.10, admin QA account, 3 made-up files in a locked 7z (encrypted headers, Arabic file name). 16 of 16 checks passed:
extract with password, new AES zip (wrong password refused), 7z, RAR refused, password asked, wrong password named, right
password; every output byte-identical, no reply showed a password, test threads and files deleted.

One defect seen live: after the password question the planner once locked the new zip with the answer. Fixed (the reply
that opens the archive never locks the new one), with two manager tests.

## Findings

- Root causes: see ADR-312 "Context".
- Found by the L03 replay and fixed: without a planner model, a wrong guess between the request and the right
  password lost the request.
- `knowledge:test` failures not from this change: the Oxlint fixture test (native binding blocked on this Windows
  machine) and the lockfile-satisfies-specs test (`@playwright/test`, `postcss` on the base commit).

## Open gaps

- L04, L05, L07: browser run, e2e spec and device matrix not run; the live check went through the API.
- L06: only the admin account ran live.
- L12: closed. The advisory fix landed on main. CI CodeQL then failed on the first push with four findings (three
  end-anchored patterns that rescan long runs of punctuation, and a digest of text CodeQL took for a password because
  of a helper's name). Fixed; the same CodeQL partition run in Linux reports 0 blocking findings.
- L13: measure packing (7z most of all) near `file.archive.repackMaxTotalMb`.
- Not built: Compare, Consensus and Escalation do not run the archive step; one archive per turn; ZIP passwords
  are ASCII only; empty folders are not kept.

## Independent review, 2026-12-22

The review blocked release. Each finding was reproduced by a failing test first.

| Finding                                                              | Fix                                                                       |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1. Ordinary words with digits were read as passwords and blanked     | Only a labelled value, or the reply to our question                       |
| 2. A new archive password was set from a guess                       | Only a clearly given value; otherwise the user is asked                   |
| 3. Passwords still reached routing, old history and plain-word turns | Reply marked at send; the whole window masked in every context assembly   |
| 4. A question on a partly locked archive got "wrong password"        | It reaches the model                                                      |
| 5. Per-byte `fill` slowed gzip, bzip2 and xz                         | Plain assignment again; lint exception for that one file (false positive) |
| 6. Operation timeout setting above what fetch allows                 | Default and maximum 290,000 ms                                            |
| 7. 500 MB re-pack in a 1 GiB tmpfs                                   | Maximum 400 MB                                                            |

Also found while fixing: status words and pasted code after "password" were read as values, and a long message made
the reading quadratic. Both fixed with tests.

The replay of the production requests was run again after these fixes: every file request delivered, and each
output matched its source. It caught one more miss, now fixed with a test: a reply that is the word `password` was
ignored.

## Second review, 2026-12-22

Blocked again: a password written as "here it is X" was not read, several replies were missed, and plain words next to
"password" were blanked across the history. Every sentence from the review is now a test (with a made-up value), in
`archive-password-messages.spec.ts` and the turn manager spec, and failed before the fix.

## Third review, 2026-12-22

Two blockers: technical terms (`iPhone-15`, `OAuth2.0`, `ISO-27001`) were blanked, and a plain word after "password"
("add the password column") could lock a new ZIP. Both are tests that failed first. Masking a 180,000-character paste
with 6,000 values now takes one pass over the text instead of one per value.
