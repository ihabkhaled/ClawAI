# 2026-12-31 - Deep research: public reuse (off), line labels on video and social pages, no future dates

- **Before:** every job searched alone. A platform record reached the report writer as unlabelled lines, so a comment
  read like the video's own words. A publication date in the future was shown as given.
- **After:** with `research.deepReuse.enabled` (seeded off), an equal later job also reads the public pages an earlier one
  opened; nothing personal is kept. Each line of a platform record says Title, Author, Caption, Transcript or
  Comment (opinion). A publication date more than two days ahead is dropped.
- **Why:** plan tasks 7.1, 7.2 and parts of 6.7, 6.8. Decision:
  [ADR-354](../13-adr/adr-354-deep-research-reuse-keeps-public-addresses-only.md).
- **Not covered:** skipping searches, single flight, the "from earlier research" note, audio samples and frames, date
  scope, the independent reviewer model.
