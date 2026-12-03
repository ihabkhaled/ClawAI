// What costs a user one of the month's jobs (owner decisions 2026-11-30 and 2026-12-03): only a failure that is the
// user's own doing. A limit that WE introduced (the scanner's, an outage of it, an infected file) never does.

import { HighlightErrorCode } from '@claw/shared-types';

import { HIGHLIGHT_USER_CAUSED_FAILURE_CODES } from '../constants/highlight-monthly-quota.constants';

describe('the failure codes that burn a monthly job', () => {
  it.each([
    HighlightErrorCode.HIGHLIGHT_SOURCE_SCAN_LIMIT,
    HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE,
    HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED,
    HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE,
  ])('does not include %s', (code) => {
    expect(HIGHLIGHT_USER_CAUSED_FAILURE_CODES).not.toContain(code);
  });

  it('still counts a user-owned too-long or too-large video', () => {
    expect(HIGHLIGHT_USER_CAUSED_FAILURE_CODES).toContain(
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    );
    expect(HIGHLIGHT_USER_CAUSED_FAILURE_CODES).toContain(
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
    );
  });
});
