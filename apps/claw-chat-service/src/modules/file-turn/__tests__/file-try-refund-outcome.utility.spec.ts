import { describe, expect, it, vi } from 'vitest';
import { FileErrorCode } from '@claw/shared-types';

import { FILE_TRY_REFUNDED_TEXT } from '../../chat-messages/constants/file-try-refund.constants';
import { FILE_STOPPED_REASON, FILE_TRANSFORM_METADATA_KEY } from '../constants/file-turn.constants';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type { FileTurnOutcome } from '../types/file-turn.types';
import {
  endedWithoutFileByOurFault,
  withRefundedOutcome,
} from '../utilities/file-try-refund-outcome.utility';

const failed = (errorCode: string, errorParams?: object) => ({
  format: 'docx',
  ok: false,
  errorCode,
  ...(errorParams === undefined ? {} : { errorParams }),
});
const made = { format: 'docx', ok: true, outputs: [{ fileId: 'f1', filename: 'a.docx' }] };

const replyWith = (results: readonly object[], content = 'No file was made.'): FileTurnOutcome =>
  ({
    kind: FileTurnOutcomeKind.REPLY,
    reply: {
      response: { content } as never,
      metadata: { [FILE_TRANSFORM_METADATA_KEY]: { results } },
    },
  }) as FileTurnOutcome;

const turn = {
  userId: 'u1',
  locale: 'en' as const,
  reservation: { userMessageId: 'm1', regenerateCounter: 2 },
};

const contentOf = (outcome: FileTurnOutcome): string | null =>
  outcome.kind === FileTurnOutcomeKind.REPLY ? outcome.reply.response.content : null;

describe('endedWithoutFileByOurFault', () => {
  it.each([
    [FileErrorCode.ENGINE_UNAVAILABLE, true],
    [FileErrorCode.TIMEOUT, true],
    [FileErrorCode.BUSY, true],
    [FileErrorCode.SOURCE_CORRUPT, false],
    [FileErrorCode.PLAN_LIMIT, false],
    [FileErrorCode.UNSUPPORTED_FORMAT, false],
    [FileErrorCode.PASSWORD_REQUIRED, false],
  ])('a lone failure %s is ours: %s', (code, ours) => {
    expect(endedWithoutFileByOurFault(replyWith([failed(code)]))).toBe(ours);
  });

  it('is not ours when a file came out beside the failure (two formats, one delivered)', () => {
    expect(
      endedWithoutFileByOurFault(replyWith([made, failed(FileErrorCode.ENGINE_UNAVAILABLE)])),
    ).toBe(false);
  });

  it('is not ours when the user pressed Stop, whatever code the stop surfaced as', () => {
    const stopped = failed(FileErrorCode.TIMEOUT, { reason: FILE_STOPPED_REASON });

    expect(endedWithoutFileByOurFault(replyWith([stopped]))).toBe(false);
  });

  it('is not ours without results, and not for an answer that is not a reply', () => {
    expect(endedWithoutFileByOurFault(replyWith([]))).toBe(false);
    expect(endedWithoutFileByOurFault({ kind: FileTurnOutcomeKind.NONE, fileIds: [] })).toBe(false);
  });
});

describe('withRefundedOutcome', () => {
  const ours = replyWith([failed(FileErrorCode.ENGINE_UNAVAILABLE)]);
  const recorded = { state: 'REFUNDED', tokens: 836, creditMicroUsd: 0 };

  it('asks for the refund of this turn and says so once it is recorded', async () => {
    const access = { refundFileTry: vi.fn(async () => recorded) };

    const outcome = await withRefundedOutcome(access as never, ours, turn);

    expect(access.refundFileTry).toHaveBeenCalledWith('u1', {
      userMessageId: 'm1',
      regenerateCounter: 2,
    });
    expect(contentOf(outcome)).toBe(`No file was made.\n\n${FILE_TRY_REFUNDED_TEXT.en}`);
  });

  it('does not say it twice when the turn passes through again', async () => {
    const access = { refundFileTry: vi.fn(async () => recorded) };

    const once = await withRefundedOutcome(access as never, ours, turn);
    const twice = await withRefundedOutcome(access as never, once, turn);

    expect(twice).toEqual(once);
  });

  it.each([['PENDING'], ['NOT_OWED'], ['CAPPED']])('says nothing on %s', async (state) => {
    const access = { refundFileTry: vi.fn(async () => ({ state })) };

    expect(await withRefundedOutcome(access as never, ours, turn)).toBe(ours);
  });

  it('never fails the turn: a refund that throws, or an access without the call, leaves the reply alone', async () => {
    const throwing = { refundFileTry: vi.fn(async () => Promise.reject(new Error('away'))) };

    expect(await withRefundedOutcome(throwing as never, ours, turn)).toBe(ours);
    expect(await withRefundedOutcome({} as never, ours, turn)).toBe(ours);
  });

  it('asks nothing for a turn that is not ours to refund', async () => {
    const access = { refundFileTry: vi.fn() };
    const theirs = replyWith([failed(FileErrorCode.SOURCE_CORRUPT)]);

    expect(await withRefundedOutcome(access as never, theirs, turn)).toBe(theirs);
    expect(access.refundFileTry).not.toHaveBeenCalled();
  });
});
