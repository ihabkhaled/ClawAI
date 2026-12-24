import {
  VideoProjectStatus,
  VideoProjectStep,
  VideoShotKind,
  VideoShotStatus,
} from '../../../../generated/prisma';
import { VIDEO_PROJECT_STEP_ORDER } from '../../constants/video-project.constants';
import {
  canMoveProject,
  canMoveShot,
  canMoveStep,
  isStepComplete,
  isTerminalProject,
  nextStep,
  shotsOfStep,
} from '../video-project-transitions.utility';
import { shot } from './video-project.fixtures';

describe('project and shot moves', () => {
  it('lets a draft start, a running project finish, and nothing leave a terminal state', () => {
    expect(canMoveProject(VideoProjectStatus.DRAFT, VideoProjectStatus.QUEUED)).toBe(true);
    expect(canMoveProject(VideoProjectStatus.RUNNING, VideoProjectStatus.COMPLETED)).toBe(true);
    expect(canMoveProject(VideoProjectStatus.DRAFT, VideoProjectStatus.RUNNING)).toBe(false);
    for (const status of [
      VideoProjectStatus.COMPLETED,
      VideoProjectStatus.FAILED,
      VideoProjectStatus.STOPPED,
    ]) {
      expect(isTerminalProject(status)).toBe(true);
      expect(canMoveProject(status, VideoProjectStatus.RUNNING)).toBe(false);
    }
  });

  it('walks a shot PENDING, HELD, RUNNING, STORED, SETTLED and never skips a step', () => {
    expect(canMoveShot(VideoShotStatus.PENDING, VideoShotStatus.HELD)).toBe(true);
    expect(canMoveShot(VideoShotStatus.HELD, VideoShotStatus.RUNNING)).toBe(true);
    expect(canMoveShot(VideoShotStatus.RUNNING, VideoShotStatus.STORED)).toBe(true);
    expect(canMoveShot(VideoShotStatus.STORED, VideoShotStatus.SETTLED)).toBe(true);
    expect(canMoveShot(VideoShotStatus.PENDING, VideoShotStatus.STORED)).toBe(false);
    // the judge may send a kept clip back, once
    expect(canMoveShot(VideoShotStatus.STORED, VideoShotStatus.FAILED)).toBe(true);
    expect(canMoveShot(VideoShotStatus.SETTLED, VideoShotStatus.PENDING)).toBe(false);
    expect(canMoveShot(VideoShotStatus.SKIPPED, VideoShotStatus.PENDING)).toBe(false);
  });

  it('allows a failed shot back to pending only as the remake path', () => {
    expect(canMoveShot(VideoShotStatus.FAILED, VideoShotStatus.PENDING)).toBe(true);
    expect(canMoveShot(VideoShotStatus.FAILED, VideoShotStatus.SETTLED)).toBe(false);
  });
});

describe('steps', () => {
  it('moves one step forward at a time and ends at DELIVER', () => {
    expect(nextStep(VideoProjectStep.STORYBOARD)).toBe(VideoProjectStep.SHOTS);
    expect(nextStep(VideoProjectStep.DELIVER)).toBeNull();
    expect(canMoveStep(VideoProjectStep.SHOTS, VideoProjectStep.VOICE)).toBe(true);
    expect(canMoveStep(VideoProjectStep.SHOTS, VideoProjectStep.ASSEMBLE)).toBe(false);
    expect(canMoveStep(VideoProjectStep.VOICE, VideoProjectStep.SHOTS)).toBe(false);
    expect(VIDEO_PROJECT_STEP_ORDER).toHaveLength(7);
  });

  it('counts a step done when every shot of it is settled, skipped or drawn', () => {
    const filmed = shot({ id: 'a', status: VideoShotStatus.SETTLED });
    const drawn = shot({ id: 'b', kind: VideoShotKind.DRAWN });
    const voice = shot({ id: 'c', kind: VideoShotKind.VOICE });
    expect(isStepComplete(VideoProjectStep.SHOTS, [filmed, drawn, voice])).toBe(true);
    expect(isStepComplete(VideoProjectStep.VOICE, [filmed, drawn, voice])).toBe(false);
    expect(
      isStepComplete(VideoProjectStep.SHOTS, [
        filmed,
        shot({ id: 'd', status: VideoShotStatus.STORED }),
      ]),
    ).toBe(false);
  });

  it('never calls a step without shot rows complete by itself', () => {
    expect(isStepComplete(VideoProjectStep.ASSEMBLE, [])).toBe(false);
    expect(shotsOfStep(VideoProjectStep.CHECK, [shot()])).toEqual([]);
  });
});
