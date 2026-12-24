import { VideoShotKind, VideoShotStatus } from '../../../../generated/prisma';
import { ProjectEndingOutcome } from '../../enums/video-project.enums';
import { canAssembleFromKept, decideEndingWithoutVideo } from '../video-project-ending.utility';
import { minutesFromNow, NOW, project, shot } from './video-project.fixtures';

const kept = (id: string, over: Parameters<typeof shot>[0] = {}) =>
  shot({
    id,
    status: VideoShotStatus.SETTLED,
    chargedMicroUsd: 400_000,
    vendorCostMicroUsd: 300_000,
    keepUntil: minutesFromNow(60),
    ...over,
  });

describe('ending without a video', () => {
  it('retries the assembly from the kept shots before it refunds anything', () => {
    const ending = decideEndingWithoutVideo({
      project: project({ assembleAttempts: 0 }),
      shots: [kept('a'), kept('b')],
      now: NOW,
      maxAssembleAttempts: 2,
    });
    expect(ending).toEqual({ outcome: ProjectEndingOutcome.RETRY_ASSEMBLE });
  });

  it('refunds the user and books the vendor bill as platform loss when the retries are used up', () => {
    const ending = decideEndingWithoutVideo({
      project: project({ assembleAttempts: 2 }),
      shots: [kept('a'), kept('b')],
      now: NOW,
      maxAssembleAttempts: 2,
    });
    expect(ending).toEqual({
      outcome: ProjectEndingOutcome.REFUND_NO_VIDEO,
      refundMicroUsd: 800_000,
      platformLossMicroUsd: 600_000,
    });
  });

  it('refunds when a kept shot was already deleted', () => {
    const ending = decideEndingWithoutVideo({
      project: project(),
      shots: [kept('a'), kept('b', { keepUntil: minutesFromNow(-1) })],
      now: NOW,
      maxAssembleAttempts: 2,
    });
    expect(ending.outcome).toBe(ProjectEndingOutcome.REFUND_NO_VIDEO);
  });

  it('refuses to assemble when a needed shot never produced bytes', () => {
    expect(
      canAssembleFromKept([kept('a'), shot({ id: 'c', status: VideoShotStatus.FAILED })], NOW),
    ).toBe(false);
  });

  it('ignores drawn and skipped shots, so a drawn-only project can assemble again', () => {
    expect(
      canAssembleFromKept(
        [
          shot({ id: 'd', kind: VideoShotKind.DRAWN }),
          shot({ id: 'e', status: VideoShotStatus.SKIPPED }),
        ],
        NOW,
      ),
    ).toBe(true);
  });
});
