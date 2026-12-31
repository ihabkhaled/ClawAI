# 2026-12-31 - Fixes from the full UI and language test round, and its retest

One batch from a test-all-first round (local stack, mocked AI and search), its retest and two reviews.

## Security and privacy

| Before                                                                         | After                                                                                             |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Deleting a chat left its public link and picture copies live                   | The delete revokes the link and frees the copies; a migration revokes links already orphaned      |
| Another user's file id was accepted on a send, and publishing could copy it    | 404 `ATTACHMENT_NOT_FOUND` on every chat POST that names files; `publish-copy` compares the owner |
| A rotated refresh token still worked for a short time after logout             | Logout ends the whole session family, and a refresh racing it is swept                            |
| Redirects, cached pages and a trailing-dot host passed the blocked-domain list | Every hop and the final address are judged, with the dot stripped                                 |
| Spreadsheet formulas could block file generation for everyone                  | A workbook has a read budget; past it a formula stays text                                        |
| A NUL byte gave a 500; `%` and `_` acted as wildcards in search                | Dropped before validation; searched literally                                                     |

## Money and plans

- Bought credit must cover the admin threshold by itself to open a model outside the plan's classes (the rule is still off by default).
- Deep research from chat, Compare and the labs needs the research permission, not the plan's research switch; count, credit and price are decided as on the research page.
- Billing pages follow the plan's switches, show the quote's price and a failed quote, and never confirm one plan with another plan's quote.
- A multi-page search counts every billed page against units and the vendor's daily cap.

## Chat, files and answers

- A second send keeps progress and Cancel, says the running answer will stop, and replaces runs across replicas.
- A failed upload chip blocks Send; a carried-over file is no longer listed again on a later answer.
- A total in a generated spreadsheet is really in the file.
- Pictures no longer stay "Processing" when OCR cannot start.
- Code, maths, footnotes and CJK text render and export correctly.

## Screens and languages

- The phone and tablet bottom bar follows the side menu: Chat first, More last, the rest swipes.
- The swiping strip opens at its start. On a page further along it rests on a tab's leading edge with the
  current tab whole, in left-to-right and right-to-left (`utilities/nav-strip-scroll.utility.ts`).
- Bottom bar labels do not break inside a Japanese or Chinese phrase (the "More" label).
- The install card and the tour offer sit above the message box.
- Confirm boxes for destructive actions, field errors and Retry buttons where they were missing.
- Untranslated and clipped texts fixed in the 13 locales.

## Deploy

New migration: chat-service `20261231230000_share_unfinished_answers_and_orphans`. research-service and file-service go out before or with chat-service; until then redirected and shared pictures are dropped.

## Not done

- A publish finishing at the same moment as a delete is closed by a re-check, not by a lock.
- A revoked share keeps its stored text.
- A blocked site can still be contacted while a picture is fetched; the picture is then dropped.
- The new full-price and refund rules for Deep research are still not released.
- The coding agent's fixes ship from its own repository, not with this change.

## Charts on a phone

- The donut legend broke words apart beside the ring; it now drops under the ring.
- Bar and line chart text was about 5px on a phone; it is now HTML at 12px (`ChartAxisLabels`), in both directions.
