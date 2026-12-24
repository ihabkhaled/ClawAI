import { describe, expect, it, vi } from 'vitest';

import { FILE_TRY_REFUNDED_TEXT } from '../../constants/file-try-refund.constants';
import { refundedText, withRefundNotice } from '../file-try-refund-notice.utility';

const TURN = { userMessageId: 'msg-1', regenerateCounter: 0 };
const WRITTEN = {
  made: false as const,
  response: { content: 'No file was made.', provider: 'p', model: 'm' } as never,
  release: 'BUSY' as const,
};

describe('the refund sentence of a failed file try', () => {
  it('exists in all 13 languages', () => {
    expect(Object.keys(FILE_TRY_REFUNDED_TEXT).sort()).toEqual(
      ['ar', 'de', 'en', 'es', 'fa', 'fr', 'hi', 'it', 'ja', 'pt', 'ru', 'th', 'zh'].sort(),
    );
    for (const text of Object.values(FILE_TRY_REFUNDED_TEXT)) {
      expect(text.trim().length).toBeGreaterThan(10);
    }
  });

  it('is added only when the refund is recorded', async () => {
    const access = {
      refundFileTry: vi
        .fn()
        .mockResolvedValue({ state: 'REFUNDED', tokens: 1_069, creditMicroUsd: 0 }),
    };

    const answer = await withRefundNotice(access, WRITTEN, { userId: 'u1', locale: 'de' }, TURN);

    expect(answer.response.content).toBe(`No file was made.\n\n${refundedText('de')}`);
    expect(access.refundFileTry).toHaveBeenCalledWith('u1', TURN);
  });

  it.each([
    ['PENDING', { state: 'PENDING' }],
    ['CAPPED', { state: 'CAPPED' }],
    ['NOT_OWED', { state: 'NOT_OWED' }],
  ])('says nothing on %s, since nothing was recorded', async (_name, reply) => {
    const access = { refundFileTry: vi.fn().mockResolvedValue(reply) };

    await expect(
      withRefundNotice(access, WRITTEN, { userId: 'u1', locale: 'en' }, TURN),
    ).resolves.toBe(WRITTEN);
  });
});
