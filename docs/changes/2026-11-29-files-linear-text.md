# Long text can no longer freeze the file, memory and plugin services, and big uploads use less memory

## What was wrong

**Twelve places could be frozen by one long, odd piece of text.** Each used a pattern that looks for a run
of the same character at the end of a text ("trailing dots", "trailing slashes", "an `eyJ` start"). When the
run is long and does NOT reach the end, the pattern starts over from every character of the run, so the time
grows with the square of the length. While it runs, the whole service answers nothing else. We timed the old
code on the longest input each place accepts:

| Where                                                           | Input              | Old code | New code |
| --------------------------------------------------------------- | ------------------ | -------- | -------- |
| Memory: secret check on every create and update (the JWT shape) | 250,000 characters | 19.9 s   | 3.3 ms   |
| Memory: reading the extraction model's reply                    | 200,000 characters | 12.9 s   | 0.2 ms   |
| Memory: reading the sensitivity model's reply                   | 200,000 characters | 6.5 s    | 0.1 ms   |
| File generation: title taken from the request                   | 200,000 characters | 22.4 s   | 1.8 ms   |
| File generation: file name from a title                         | 200,000 characters | 19.4 s   | 4.0 ms   |
| File generation: download name                                  | 200,000 characters | 19.4 s   | 0.3 ms   |
| File generation: workbook sheet name                            | 200,000 characters | 18.0 s   | 0.1 ms   |
| Files: archive entry name (trailing slashes)                    | 200,000 characters | 17.2 s   | 0.1 ms   |
| Files: slide and sheet order in a deck or workbook              | 200,000 characters | 16.4 s   | 0.1 ms   |
| Files: base URL of a transcription provider                     | 200,000 characters | 15.5 s   | 0.1 ms   |
| Files: public site URL of a published page                      | 200,000 characters | 14.0 s   | 0.1 ms   |
| Plugins: local name of an MCP server's tool                     | 200,000 characters | 16.2 s   | 0.7 ms   |

The ones a user can reach directly are the memory create (any logged-in user), the file name and title
(any prompt), and the archive entry name (any uploaded archive). The memory and plugin ones also take text a
model wrote, which can echo a web page.

A related problem showed up while checking archives: a refused archive entry with a 200,000-character name
was checked by building every parent folder as its own string (a 65,535-character `a/a/a/...` name took
5.3 s and 1 GB of memory), and the refusal then repeated the whole name in the log and in the stored error
text, which chat hands to the model.

## What changed

- Every pattern above is now a short loop or an index lookup with exactly the same answer. Each one has a
  test that runs the old pattern and the new code on thousands of generated inputs and checks they agree, and
  a test that gives it 200,000 hostile characters and requires an answer in under half a second.
- The JWT check in memory is a small scanner instead of a pattern (no pattern can skip the restarts inside one
  long run). The credit card pattern lost its nested repeat with the same matches.
- Archive entry names: trailing slashes are trimmed by a loop; a file written through a link is found with
  one pass and a rolling hash (every hit is confirmed by comparing the text, so a collision can never refuse
  a good archive). Messages and log lines show at most the first 200 characters of an entry name and its
  length; the entry is still judged on its full name. This covers every message that names an entry: the
  policy refusals, the listing parser ("malformed size", "impossible size"), the output-path guard, the
  "inflated past its declared size" check and the three office-document size messages.
- A name such as `x.constructor` no longer gets the `Object` function as its MIME type (found while testing).

## Big uploads use less memory

Six 45 MB uploads finishing together peaked the file service near 1.5 GB (measured by
`scripts/qa/stress-files.mjs` earlier today). Finishing an upload holds the file several times over (the
bytes, the base64 copy for the database, the copies the database driver makes), and extracting its text does
it again. What changed:

- The pieces are added up from disk first and read straight into one buffer of the right size, without
  blocking (before: every piece read synchronously, then joined, so the file was held twice).
- Uploads write and read the stored file without blocking the service.
- Writes no longer read the row back: creating a file, updating its status, saving its text and recording
  archive details used to bring the whole base64 copy and the whole text back through the driver, and nothing
  used them.
- Work on a whole file now waits for a place in a 64 MiB budget (one 45 MB file at a time). Small files never
  wait; a file waits at most 90 s and then starts anyway; a file larger than the budget runs alone.
  What is stored and what a route answers do not change; only when each file runs. A 3 MB upload with
  Arabic, Japanese and German text came back byte for byte: the download, the stored copy and the extracted
  text all matched what was sent.

Measured with `scripts/qa/stress-files.mjs` on the local stack, a fresh container each time:

| Six 45 MB uploads at once                          | Before                   | After                   |
| -------------------------------------------------- | ------------------------ | ----------------------- |
| file-service peak memory (docker stats)            | 1534 MiB                 | 629 MiB                 |
| peak RSS of the process, fresh (probe)             | 2325 MiB                 | 1125 MiB                |
| the six uploads finish (p50 / p95)                 | 7.8 s / 9.3 s            | 9.7 s / 12.9 s          |
| Files list during them (requests, p50 / p95 / max) | 227, 134 / 723 / 1717 ms | 1315, 35 / 125 / 362 ms |
| Files list, 30 users at once (p95)                 | 274 ms                   | 176 ms                  |
| twelve 45 MB downloads, six at once (p95)          | 6.2 s                    | 5.7 s                   |

The six uploads take 2 to 4 s longer because they finish one after another. The memory that remains above an
idle service is mostly garbage the runtime has not collected yet (a profile that collected after every step
peaked at 379 MiB for one file instead of 613 MiB); lowering it further needs a runtime setting for the file
service container, which is the infra track.

## For people using the product

Nothing to do. Very large uploads may take a few seconds longer to finish when several arrive together, and
the file shows "processing" a little longer for the ones that wait their turn.
