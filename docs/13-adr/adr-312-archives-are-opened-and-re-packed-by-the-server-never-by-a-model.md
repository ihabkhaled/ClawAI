# ADR-312: Archives are opened and re-packed by the server, never by a model

- Status: Accepted (2026-12-22).
- Extended by: [ADR-318](adr-318-one-file-turn-in-chat-plans-all-file-work.md) (same day): this step is now one lane of the file turn.
- Extends: [ADR-114](adr-114-seven-zip-wasm-for-every-archive-format.md) (the engine and the password dialog),
  [ADR-231](adr-231-read-it-all-write-it-all.md) (long-input reading).
- Rules: [rule 59](../../rules/59-chat-surfaces-are-one-pipeline.md), [rule 67](../../rules/67-turn-intent-is-semantic-keywords-are-only-the-fallback.md),
  [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md), [rule 76](../../rules/76-business-and-operational-numbers-are-registry-settings.md).

## Context

On 2026-12-21 a user could not get a password-protected 7z opened or turned into a ZIP from chat. Causes:

1. A password typed in a message never reached file-service; only the frontend dialog could unlock.
2. No "give the files back" operation existed. "Make it a zip" went to FILE_GENERATION, where a model writes text and
   the converter zips that text. The extracted bytes never reached the output.
3. Long-input reading used the turn's provider, so a FILE_GENERATION turn started one file job per part.
4. The failed job showed a generic message (the real cause was a 30 s store timeout).
5. "Generating ... file" is written when a job is queued, and only the latest message's files reached context.

## Decision

1. **One step before any model.** `ArchiveTurnManager` (chat-service) runs when the thread holds an archive. A planner
   model says read, extract, re-pack or nothing; keywords are only the fallback. Passwords are masked in the planner prompt.
2. **file-service does the work** on the stored bytes: `POST internal/files/:id/archive-operation` (service token, owner
   checked, 404 for anyone else). Passwords come from the user's own messages, this one or an earlier one.
3. **The reply is fixed code, not prose.** `ArchiveResultCode` plus `metadata.archiveResult`; the frontend translates it.
   A file is named only when it is stored. No model writes the reply or the bytes.
4. **The new archive** is built from the stored children, byte for byte. The output is not scanned again: every input
   passed every check when the source was opened, and no user byte is added.
   **Output formats are ZIP (default) and 7z only** (owner decision, 2026-12-22):
   - ZIP: AES-256. Classic ZipCrypto only when the user asks for one Windows Explorer can open, and the reply says it is weak.
   - 7z: AES-256 with encrypted file names; any password characters. Compression level 1, because packing runs in process.
   - RAR, TAR and everything else are refused (`OUTPUT_FORMAT_UNSUPPORTED`) with the offer of ZIP or 7z. 7-Zip cannot
     write RAR, and RARLAB's `rar` is licensed software that is not installed.
   - "Unzip" with no new password and no format hands the files back one by one, up to `file.archive.looseMaxFiles`
     (one daily slot for all). It used to answer with one more ZIP, which is what the user wanted to be rid of.
     **Inputs** stay ZIP, 7z, RAR (2 to 5, encrypted names included), TAR, GZIP, BZIP2 and XZ.
5. **Passwords** are never logged, stored, put in events or history sent to a model, or passed to an OS process
   (7-Zip is WASM, in process). The user's own message keeps what the user typed.
   - **What may protect a new archive:** only a value next to a password label, or the reply to our password
     question. A labelled value too unsure to set (several words, no quotes) is never set; the user is asked.
     The answer to "what is this archive's password?" only opens it: it never locks the new archive, even when the
     planner says so; the new file is locked only if the interrupted request asked for that.
   - **What is only tried and hidden:** in a message that mentions a password, or answers our question, every word
     mixing letters, digits and one of `!@#$%^&*~` (not `- . _ /`, so `iPhone-15` and `user_id2` stay; letters and digits
     are enough in a reply that is not a question). People write "here it is X", with nothing that marks the value.
   - **A plain word after a label** is a value only when it answers our question, follows "is" or ":", or ends a
     message that mentions an archive ("zip it with password X"). `pass X` and `pw X` are read only beside an archive,
     and only when X is password-shaped.
   - **What is hidden where:** always whole words, never parts of one. A plain dictionary word is hidden only in the
     message that gave it. A password-shaped value, or a reply to our question, is hidden across the whole history
     window, on every lane that assembles context, in research, the thread title and routing, and in what
     cross-thread retrieval quotes from the user's other chats (ADR-087; hidden chat by chat, before the excerpt
     is scored, so a hidden reply is not quoted at all). The answer to our
     question is marked at send (`metadata.answersArchivePassword`, set by the server) so routing and research do not
     read it.
   - A chat with no file and no talk of an archive is left as typed.
   - A question about a partly locked archive is answered from what can be read, unless that message itself gave a
     password that did not work.
6. **Limits are settings** `file.archive.*` (unpacked size, entries, depth, ratio, re-pack size and count, password
   candidates, left-out names in a reply) and `chat.archive*` (operation, state-check and unpacking waits, the poll
   interval, how far back files and messages are read, the planner output room). The most passwords in one request is a
   `security` invariant in `@claw/shared-types`. The `ZIP_MAX_*` / `ZIP_COMPRESSION_RATIO_THRESHOLD` env vars are
   removed. ClamAV down means refusal.
   - Two maximums come from the runtime: `chat.archiveOperationTimeoutMs` stops at 290,000 (the HTTP client drops a
     request unanswered for 300 s), and `file.archive.repackMaxTotalMb` at 400 (the files and the new archive share the
     1 GiB staging tmpfs).
7. A FILE_GENERATION provider is never used to read a long attachment, and a failed generation stores its reason.

No new dependency and no Dockerfile change.

## Consequences

- Compare, Consensus and Escalation do not run the archive step yet (open rule 59 gap). Their history is masked,
  the prompt typed in that turn is not.
- A password in a message that neither mentions a password nor answers our question is not used; the user is asked.
- A password made of letters only, written mid-sentence with no label, is not found.
- A ZIP password must be printable ASCII (the engine refuses others). AES ZIPs do not open in Windows Explorer.
- Chat attempts do not use the dialog's 3-attempt counter; they are bounded per turn by
  `file.archive.maxPasswordCandidates`.
- One archive per turn: the newest attached one.
- The new archive holds files only: empty folders are not kept, and a symlink entry in a RAR comes out as a
  small text file holding its target (no link is ever made).
- Re-packing uses no file-generation quota.
