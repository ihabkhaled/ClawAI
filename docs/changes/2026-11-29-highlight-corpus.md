# Highlight Studio has a test corpus and a runner, ready for the first real run

**What people see.** Nothing. This is a tool for the team: 18 public videos on 11 platforms (a 2 h+ video, an
Arabic one, five spoken languages, portrait and landscape, only content that is free to analyse) and a script,
`scripts/qa/live-highlight-studio.mjs`, that will run each one through Highlight Studio and check what comes out (the
clips, their titles, descriptions and tags, the progress stream, the cost cap). It proves the owner's "more than 10
videos on different platforms" requirement once the feature exists.

**What was checked.** All 18 links answered the existing video-link check with the platform, length and portrait flag
the corpus states (0 mismatches of 18), and the platform sweep printed 18 of 18 as expected. Highlight Studio itself has
no routes yet, so the script stops with "Highlight Studio is not deployed here"; its job, stream, media and video
checks ran only against a stand-in built from the shared contract, so the first real run may still show small
differences in shapes.

**Fixed in review.** The default model picks used bare names while the model catalogue stores `models/<name>`, so the
first estimate would likely have refused every pick: the script now writes the catalogue form and asks once more with the
bare names. The "R12 met" verdict is now the QA design's (at least 14 videos on 10 platforms, a 2 h+ video, Arabic and 5
languages), not "more than 10 videos". A lagging progress snapshot no longer fails a healthy job, a poll that gets no
answer no longer cancels a paid job, a create request that timed out is asked again with the same idempotency key, and
Ctrl-C winds the run down (exit 130).

**Cost and care.** A full run takes hours and approves spend up to its $30 default cap (the owner's whole test budget); most of the videos are official uploads
whose clips must stay local and be deleted after review (the script never uploads to YouTube). The corpus page lists
how to keep the links current and what each licence allows: `docs/09-testing/highlight-studio-test-corpus.md`.
