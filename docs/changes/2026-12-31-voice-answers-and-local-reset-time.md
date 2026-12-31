# 2026-12-31: voice answers to questions, and the limit reset in local time

Before: the questions panel took clicks and typing only; limit notices said "midnight UTC" or "next week".

After: a voice note can answer one question or all of them. It is read through the existing
`/files/transcribe-text` route (scanned first, billed, nothing stored), and the words are shown for
checking before Send. Daily, weekly and monthly notices name the reset date and time in the reader's
own time zone and language.

Why in the browser: the windows are fixed UTC boundaries, so no new server field was needed.

Stale when: a window stops being a UTC day, Monday week or calendar month, or the server starts
sending the reset time.
