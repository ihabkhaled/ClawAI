# ADR-359: Picture cards are our own checked copies

- Status: Accepted, switched off (`chat.answerPictures.enabled`)
- Date: 2026-12-31
- Asked by: the owner, who accepted the legal risk of showing other sites' pictures

## Context

The owner wants an answer to show pictures from the web pages it used: small, enlarged in place on a click, with a
download, and without pictures that look copyrighted or watermarked. A picture from another site is untrusted bytes. If
the browser loaded it directly, the site would learn who reads the answer, and the content security policy would have to
allow every host.

## Decision

1. **Only pictures a cited page names for itself** (`og:image`, then `twitter:image`). research-service keeps that
   address with the cached page (`page_cache.pictureUrl`) and answers from the cache only: no page is opened, no
   allowance is spent, and the operator's domain list applies to the page and to the picture,
   and to the address a redirect of the picture ends on (asked after the copy, 2026-12-31).
2. **file-service fetches, never the browser and never chat-service.** Pinned egress with private addresses refused, a
   size and time cap, type taken from the bytes (JPEG, PNG, WebP, GIF; so no SVG and no HTML), then the scan, then the
   size from the header (small ones are icons and tracking pixels, huge ones are bombs), then a re-encode to a JPEG of
   at most 300 KB in the isolated convert worker. The original is never stored. The copy is scanned again when stored.
3. **A model looks at every picture before anyone sees it.** One call per answer on the admin's `VISION_HELPER` models,
   with a fixed instruction. Only a clear `SHOW` passes: a watermark, a copyright line, an unsafe or useless picture, a
   missing verdict or an unreadable reply all mean no picture. Hosts of picture agencies are never fetched.
4. **After the answer, once.** The web asks for the cards of a fresh answer. One database statement gives the work to one
   caller, whatever the number of tabs and replicas. The result is stored on the message (`metadata.answerPictures`),
   "none" included, so an answer is not paid for twice.
5. **The user pays for the look like helper vision** (held, then settled on measured use, counted in the token quota),
   and only on plans with helper vision. Local-only chats never ask.
6. The copy is the user's own hidden file (`FilePurpose.WEB_PICTURE`), deleted after `file.webPictures.retentionDays`.
   The card then keeps its title and source link.

## Consequences

- The content security policy does not change: a card shows a `blob:` of our own file.
- Every surface that draws `AnswerBody` with its message has the cards (rules/59). Not covered: the coding agent, public
  shares, Thread articles, the judge and critic, sub-answers inside lab cards.
- A page read before this change, or by a reader that returns text only, has no picture address. Pages found by a
  provider's own search tool are never opened by us and have none either.
- The check is a model's opinion. It lowers the chance of showing a protected picture; it does not prove a licence. The
  row says that pictures belong to their owners.
- A deleted chat leaves its copies until they expire.

## Before it is switched on

- Decide who pays for the look: the user (as built) or the platform.
- Try it with a real vision model on watermarked and clean pictures, and in a browser on a phone and in Arabic.
- Publish its marketing page (rules/66).

## Alternatives

- Load the picture from its site: leaks the reader, needs an open `img-src`, and skips the scan.
- Search for pictures with a provider: costs per search, and the picture may have nothing to do with a cited page.
- Check before the answer is sent: every answer would wait for downloads and a model call.
