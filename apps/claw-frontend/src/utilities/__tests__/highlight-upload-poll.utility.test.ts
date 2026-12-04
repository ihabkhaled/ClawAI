import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_UPLOAD_POLL_MAX } from '@/constants/highlight-upload.constants';
import { highlightUploadPollMax } from '@/utilities/highlight-upload.utility';

const GIB = 1024 ** 3;

// ADR-272: a file above the scanner's own limit is scanned in windows, so the wait grows with the size.
describe('how long the browser waits for the safety check', () => {
  it('keeps the base wait for a file the scanner takes whole', () => {
    expect(highlightUploadPollMax(1)).toBe(HIGHLIGHT_UPLOAD_POLL_MAX);
    expect(highlightUploadPollMax(2_147_483_645)).toBe(HIGHLIGHT_UPLOAD_POLL_MAX);
  });

  it('adds one window of waiting per 1.25 GiB above the first window, always bounded', () => {
    const base = HIGHLIGHT_UPLOAD_POLL_MAX;
    expect(highlightUploadPollMax(2_147_483_646)).toBe(base + 600);
    expect(highlightUploadPollMax(5 * GIB)).toBeGreaterThan(highlightUploadPollMax(4 * GIB));
    expect(highlightUploadPollMax(20 * GIB)).toBe(base + 15 * 600);
    expect(Number.isFinite(highlightUploadPollMax(20 * GIB))).toBe(true);
  });
});
