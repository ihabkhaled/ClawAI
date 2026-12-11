import {
  HighlightClipEditStatus,
  HighlightClipFraming,
  HighlightRefundStatus,
  HighlightRenditionAspect,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { HighlightWalletScope } from '@/enums/highlight.enum';
import { englishT, highlightClip, highlightJob } from '@/utilities/__tests__/highlight-ui.fixture';
import {
  checkHighlightRecut,
  formatHighlightRecutTime,
  highlightRecutDraft,
  isHighlightClipRecutting,
  parseHighlightRecutTime,
} from '@/utilities/highlight-recut.utility';
import { highlightWalletMessage } from '@/utilities/highlight-wallet.utility';

const clip = highlightClip({ sourceDurationMs: 600_000 });
const draft = highlightRecutDraft(clip);

describe('highlight re-cut times', () => {
  it.each([
    ['83', 83_000],
    ['1:23', 83_000],
    ['1:23.5', 83_500],
    ['1:02:03', 3_723_000],
    [' 0:09 ', 9000],
  ])('reads %s', (text, expected) => {
    expect(parseHighlightRecutTime(text)).toBe(expected);
  });

  it.each(['', 'abc', '-3', '1:2:3:4', '1.5:00', '1::2', '1e3', '1.2.3'])(
    'refuses "%s"',
    (text) => {
      expect(parseHighlightRecutTime(text)).toBeNull();
    },
  );

  it('writes a time it can read back', () => {
    expect(parseHighlightRecutTime(formatHighlightRecutTime(3_723_400))).toBe(3_723_400);
  });
});

describe('highlight re-cut form', () => {
  it('opens with the clip as it was made, filled and captioned', () => {
    expect(draft).toEqual({
      start: '1:01',
      end: '1:35',
      aspect: HighlightRenditionAspect.PORTRAIT,
      framing: HighlightClipFraming.FILL,
      captions: true,
    });
  });

  it('turns a valid draft into the request', () => {
    expect(
      checkHighlightRecut(clip, {
        ...draft,
        start: '1:05',
        aspect: HighlightRenditionAspect.SQUARE,
      }),
    ).toEqual({
      problem: null,
      request: {
        startMs: 65_000,
        endMs: 95_000,
        aspect: HighlightRenditionAspect.SQUARE,
        framing: HighlightClipFraming.FILL,
        captions: true,
      },
    });
  });

  it.each([
    [{ start: 'x' }, 'highlights.recut.timeInvalid'],
    [{ start: '1:34' }, 'highlights.recut.tooShort'],
    [{ end: '5:00' }, 'highlights.recut.tooLong'],
    [{ start: '9:00', end: '11:00' }, 'highlights.recut.pastEnd'],
    [{ start: '3:00', end: '3:30' }, 'highlights.recut.noOverlap'],
  ])('refuses %o', (patch, key) => {
    const checked = checkHighlightRecut(clip, { ...draft, ...patch });
    expect(checked.request).toBeNull();
    expect(checked.problem?.key).toBe(key);
    expect(englishT(key, checked.problem?.params)).not.toContain('{');
  });

  it('is busy only while a cut is queued or rendering', () => {
    const edit = (status: HighlightClipEditStatus) =>
      highlightClip({
        latestEdit: {
          id: 'edit-1',
          startMs: 61_000,
          endMs: 95_000,
          aspect: HighlightRenditionAspect.PORTRAIT,
          framing: HighlightClipFraming.FIT,
          captions: false,
          status,
          errorCode: null,
          createdAt: '2026-12-11T00:00:00.000Z',
        },
      });
    expect(isHighlightClipRecutting(edit(HighlightClipEditStatus.QUEUED))).toBe(true);
    expect(isHighlightClipRecutting(edit(HighlightClipEditStatus.RENDERING))).toBe(true);
    expect(isHighlightClipRecutting(edit(HighlightClipEditStatus.READY))).toBe(false);
    expect(isHighlightClipRecutting(highlightClip())).toBe(false);
    expect(highlightRecutDraft(edit(HighlightClipEditStatus.READY)).captions).toBe(false);
  });
});

describe('the wallet line of a job that made no clips', () => {
  const line = (
    status: HighlightRefundStatus,
    amountMicroUsd: number | null,
    scope = HighlightWalletScope.JOB,
  ): string =>
    highlightWalletMessage({
      job: highlightJob({
        walletChargeMicroUsd: 500_000,
        refund: { status, amountMicroUsd },
      }),
      scope,
      t: englishT,
      locale: 'en',
    });

  it('says the money was returned, with the amount', () => {
    expect(line(HighlightRefundStatus.REFUNDED, 500_000)).toMatch(
      /made no clips.*\$0\.5.*returned/u,
    );
    expect(line(HighlightRefundStatus.REFUNDED, 500_000, HighlightWalletScope.LIST)).toMatch(
      /\$0\.5.*returned to your wallet/u,
    );
  });

  it('says it is still on its way', () => {
    expect(line(HighlightRefundStatus.PENDING, null)).toBe(
      englishT('highlights.job.walletRefundPending'),
    );
  });

  it('says nothing was taken when there was nothing to give back', () => {
    expect(line(HighlightRefundStatus.REFUNDED, 0)).toBe(englishT('highlights.job.walletNothing'));
  });
});
