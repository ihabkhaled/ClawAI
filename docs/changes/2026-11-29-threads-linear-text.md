# Threads: hostile text no longer stalls the services, and grouped bank account numbers are caught

## What changed for you

- **A bank account number written in groups is now found.** `EG38 0019 0005 0000 0000 2631 8000 2`, `DE89 3704 0044 0532 0130 00` and
  `GB29-NWBK-6016-1331-9268-19` were passing the sensitive-details check; only an unbroken account number was caught.
  Now the check reads groups separated by a space or a hyphen, and accepts a number only when it has the exact length for
  its country and passes the bank's own check-digit test, so phone numbers, invoice numbers, dates and card numbers are not
  mistaken for accounts.
- **Hide and Keep work on the whole written number.** Hide replaces the entire grouped account (`EG••••0002`) and nothing
  around it. Keep records one fingerprint of the number, the same one whatever the spacing, dashes or capital letters.
- **A very long or hostile text can no longer freeze a Thread for seconds or minutes.** A model reply, a fetched page or
  a topic of 200,000 characters made up of one repeated symbol used to keep the service busy for 2 to 28 seconds (over a
  minute for citation markers, and 2.5 minutes for a topic that is one repeated quotation mark). The same text is now
  handled in well under a second (the slowest, a whole safety check of a 200,000 character article, takes 0.08 s).
  Results are unchanged for normal text.
- **One more hidden slow spot was closed in the review.** When an owner accepts evidence gaps, the service looks for the
  limitations section of the draft heading by heading. A single draft line made of `# a`, thousands of blanks and one
  letter took 5 seconds at 4,000 blanks (the time grows with the cube of the length, so minutes for a long line). Headings
  are now read by the same linear reader the format check uses (4 ms for 200,000 blanks).

## Where

- Threads service: translation checks, base-URL and citation-URL trims, slug, board excerpt, grouped IBAN detection.
- Thread generation service: citation markers, role and format replies, step excerpts (secret and URL redaction), the
  format guard, the research hints read from the topic (quoted titles, repository names), reasoning tags, and the
  heading lines read for accepted gaps.
- Notes: both services' `CLAUDE.md` and service guides, QA record `docs/qa-evidence/2026-11-29-threads-linear-text.md`.

## Proof

Each replaced pattern has a test that runs the old pattern and the new code on thousands of small generated texts and
requires the same result, plus a test that gives 200,000 hostile characters and requires an answer within 500 ms.
