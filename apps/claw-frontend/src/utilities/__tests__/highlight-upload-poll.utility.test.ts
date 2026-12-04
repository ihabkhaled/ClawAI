import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_UPLOAD_POLL_MAX } from '@/constants/highlight-upload.constants';
import { highlightUploadPollMax } from '@/utilities/highlight-upload.utility';

const GIB = 1024 ** 3;

// ADR-272: a file above the scanner's own limit is scanned in windows, so the wait grows with the size.
describe('how long the browser waits for the safety check', () => {
  it('outlasts the server: its one-hour backstop, then 20 minutes for every extra window', () => {
    expect(HIGHLIGHT_UPLOAD_POLL_MAX).toBeGreaterThanOrEqual(60 * 60);
    expect(highlightUploadPollMax(4 * GIB) - HIGHLIGHT_UPLOAD_POLL_MAX).toBe(2 * 20 * 60);
  });

  it('keeps the base wait for a file the scanner takes whole', () => {
    expect(highlightUploadPollMax(1)).toBe(HIGHLIGHT_UPLOAD_POLL_MAX);
    expect(highlightUploadPollMax(2_147_483_645)).toBe(HIGHLIGHT_UPLOAD_POLL_MAX);
  });

  it('adds one window of waiting per 1.25 GiB above the first window, always bounded', () => {
    const base = HIGHLIGHT_UPLOAD_POLL_MAX;
    expect(highlightUploadPollMax(2_147_483_646)).toBe(base + 1200);
    expect(highlightUploadPollMax(5 * GIB)).toBeGreaterThan(highlightUploadPollMax(4 * GIB));
    expect(highlightUploadPollMax(20 * GIB)).toBe(base + 15 * 1200);
    expect(Number.isFinite(highlightUploadPollMax(20 * GIB))).toBe(true);
  });
});
