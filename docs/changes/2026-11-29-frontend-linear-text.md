# Long text no longer freezes the browser, and mixed Arabic and English reads right

**Long or hostile text.** Exporting an answer or a Thread as a text file, opening a public Thread
with one very long heading, a very long runtime model name, and the writing check that runs on a
chat message could each keep a browser tab (or a server) busy for 10 to 45 seconds when the text was
built to be slow, because the pattern that read it looked at the same characters again and again.
They now read the text in one pass, so the time grows only with its size. A 200,000-character
hostile text takes well under half a second, and normal text gives exactly the same result as
before (the old patterns run beside the new code on thousands of generated inputs in the tests).

**Arabic with English.** Lab result cards (Best of N, Consensus, Cost ensemble, Decompose,
Pipeline, Repair, Role pack, Verify), the raw views of Compare and of an expanded answer, the work
log, the Thread article, and Thread cards, comments and suggestions now take their direction from
their own text, line by line. An Arabic answer that opens with an English product name reads right
to left; an English line inside it reads left to right.

**Work log on the lab pages.** The labs now show the same work log as chat, so "Reading all 12
parts of x.txt" and "The answer is long, writing part 2" appear while a lab runs.

**Live & Videos history.** A video summary opened from the history shows each card at its place in
the video (4:05), not at the clock time it was processed. This needs one small addition in the
live service (listed in the QA record); until then history keeps the clock times.
