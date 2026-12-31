# ADR-355: A private Deep research link keeps its token out of every URL a server sees

- Status: Accepted
- Date: 2026-12-31
- Asked by: the owner (paid Deep research, task 29: a private live share link)

## Context

A chat share is a re-published snapshot at `/share/chat/<id>` with no expiry. A research report needs a link that
follows the job live, ends on its own and can be taken back. The plan proposed `/shares/deep-research/<token>`, which
would put a bearer secret into the edge log, the frontend log and analytics, and needed a masked log format.

## Decision

1. The page is `/shares/deep-research#<token>`. A fragment is never sent to a server. The browser sends the token in
   the body of `POST /api/v1/research/deep/shared`, which carries no credentials.
2. The token is 32 random bytes. research-service keeps only its HMAC-SHA-256, under a key derived from
   `ENCRYPTION_KEY`. It is shown once; a new link replaces the old one.
3. One link per job (`research_job_shares`). Stopping deletes the row. It is read on every request, with no cache.
4. The link ends at the earliest of its own end, the report's expiry, or the removal of the job.
5. Unknown, malformed, stopped, expired and removed links are one 404.
6. The answer is an explicit field list: state, report, page and source counts, read web sources, end date. No
   title, owner, money, model, notes or snippets. **The report itself shows the question**: its headings are the
   research sub-questions or the topic. The dialog says so.
7. Research-service owns it, beside the job. Chat sharing is not reused: it is a snapshot in another database.

## Consequences

- No access log, application log or analytics tool holds a token. No nginx log format is needed.
- The token still reaches the reader's browser history.
- A reader behind a tool that drops fragments gets the "not available" page.
- A new anonymous route exists in research-service, named in the route-guard security test. It is limited per address
  (60 a minute in the service, counted after routing so no spelling of the path avoids it, and 60 at nginx) and per
  link (600). There is no service-wide ceiling. Where IPv6
  visitors reach nginx as one gateway address, they share the 60.
- `research.deepShare.enabled` is off by default and takes every link down when turned off. A suspended or banned account's
  links are removed, and lifting the ban does not bring them back.
- The removal does not depend on the event alone: the event can be lost, so research-service asks auth-service about
  the owner on every read of a live link and removes a blocked owner's links there. While auth-service is away, shared
  pages answer 503 (refused, not shown). A link nobody read during a suspension whose event was lost still works after
  the suspension is lifted.
- The admin routes have their own edge location (64k body) in both nginx configs; they are not closed at the edge, since
  the takedown runbook calls them over the public address.
- An administrator takes one down by the reported link's token (in the body) or by job id. It blocks that job from
  being shared again and writes an audit event. There is no unblock route and no button.
- Addresses written in the report are cleaned of user names, passwords and token-like values, like the source list.
- Visitors see the version of the report the owner last saved, so an edit reaches them. Never a translation. An edited
  report is labelled as edited by the sharer, never as AI-written, and lists only the sources it still cites.
- Making a link needs `RESEARCH_USE`; seeing and stopping one's own needs only sign-in.
- Redaction of secret-shaped text is a best effort, not a control.
- Not built: password, read/download/translate switches, translation and export for visitors, saved revisions.
