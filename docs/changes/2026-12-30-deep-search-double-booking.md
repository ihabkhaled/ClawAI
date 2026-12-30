# Deep research booked each priced search twice

Date: 2026-12-30. Commit: `33d497cea7`. Evidence:
[QA record](../qa-evidence/2026-12-30-deep-search-double-booking.md).

Before: a job counted every priced search twice, and asked an engine that cannot page for page 2, storing and booking
a call that was never made.
After: a priced search is counted once and a one-call engine is asked once. Failed calls are still booked at the
estimate.
Money: a job's recorded cost and its money cap are now right. No price or cap setting changed.
Not proven: no paid deep research job was run on the deployed build for this.
