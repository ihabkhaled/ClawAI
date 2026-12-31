# Deep research: the pause screens, and the video and second-review options

Built, not switched on (2026-12-31). No setting, price rule or option list changed.

## Before

- A job waiting at its accepted limit could be answered only through the API. The web showed the deadline, no button.
- The job view sent `pause.topUp` as null, so a screen could not say what could be added.
- The video and second-review options had a price line and settings but no runner.

## After

- The chat progress card and the job page offer "add money and continue" and "finish now"; a running job with an
  accepted limit can be finished too. The server still computes every amount.
- auth-service's money view carries the smallest and largest top-up of a running job; research-service passes it on
  with the pause.
- Video option: after its own searching, the job reads the transcript (and the top comments the vendor returns) of the
  YouTube videos it found, one per slice, on the option's price line. Frames and audio are not read. A video that gives
  no words is not counted or charged.
- Second review: once the report is whole, one model other than the writer checks it against the sources it cites, on
  the option's price line. Without another writer model or a usable answer the report goes out without it.

## Why

An owner could be asked for money on a screen that had no way to answer. The two options were sold by the design but
nothing ran them.

## Limits

- A rewrite of a report does not include the second review.
- A crash in the middle of a review can leave that option's money booked for a review the report does not hold.
- Pausing by the owner is still not built.
- Neither option is on sale: auth-service lists no option, and price rule 2 is off.
