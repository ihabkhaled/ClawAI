import { HighlightEventType, type HighlightStreamEvent } from '@claw/shared-types';

import { HIGHLIGHT_SSE_HEADERS } from '../constants/highlight-sse.constants';
import { formatStreamFrame } from '../utilities/highlight-stream-frame.utility';

// CodeQL js/reflected-xss (alert 99): the frame carries the requested job id and the job's own text. It is an
// event stream and never a page, and it must not be readable as one either.
const event = {
  id: 'job1:4',
  seq: 4,
  jobId: 'job1',
  type: HighlightEventType.JOB_SNAPSHOT,
  at: '2026-11-30T00:00:00.000Z',
  data: { title: '</script><img src=x onerror=alert(1)> a < b' },
} as unknown as HighlightStreamEvent;

describe('formatStreamFrame', () => {
  it('writes no raw less-than sign, whatever the job text holds', () => {
    expect(formatStreamFrame(event)).not.toContain('<');
  });

  it('keeps the data line the same JSON value', () => {
    const data = formatStreamFrame(event)
      .split('\n')
      .find((line) => line.startsWith('data: '));

    expect(JSON.parse((data ?? '').slice('data: '.length))).toEqual(event);
  });

  it('tells the browser never to guess another content type', () => {
    expect(HIGHLIGHT_SSE_HEADERS['X-Content-Type-Options']).toBe('nosniff');
  });
});
