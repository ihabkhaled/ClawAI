import {
  type VideoProjectStatus,
  type VideoProjectStep,
  VideoShotKind,
  type VideoShotStatus,
} from '../../../generated/prisma';
import {
  VIDEO_PROJECT_STEP_ORDER,
  VIDEO_PROJECT_STEP_SHOT_KINDS,
  VIDEO_PROJECT_TERMINAL_STATUSES,
  VIDEO_PROJECT_TRANSITIONS,
  VIDEO_SHOT_DONE_STATUSES,
  VIDEO_SHOT_TRANSITIONS,
} from '../constants/video-project.constants';
import type { VideoShotState } from '../types/video-project.types';
import { lookupKey, lookupOptional } from './video-project-lookup.utility';

export function canMoveProject(from: VideoProjectStatus, to: VideoProjectStatus): boolean {
  return lookupKey(VIDEO_PROJECT_TRANSITIONS, from).includes(to);
}

export function canMoveShot(from: VideoShotStatus, to: VideoShotStatus): boolean {
  return lookupKey(VIDEO_SHOT_TRANSITIONS, from).includes(to);
}

export function isTerminalProject(status: VideoProjectStatus): boolean {
  return VIDEO_PROJECT_TERMINAL_STATUSES.includes(status);
}

export function stepIndex(step: VideoProjectStep): number {
  return VIDEO_PROJECT_STEP_ORDER.indexOf(step);
}

export function nextStep(step: VideoProjectStep): VideoProjectStep | null {
  return VIDEO_PROJECT_STEP_ORDER[stepIndex(step) + 1] ?? null;
}

export function canMoveStep(from: VideoProjectStep, to: VideoProjectStep): boolean {
  return stepIndex(to) === stepIndex(from) + 1;
}

function lookupKinds(step: VideoProjectStep): readonly VideoShotKind[] | undefined {
  return lookupOptional(VIDEO_PROJECT_STEP_SHOT_KINDS, step);
}

export function shotsOfStep(
  step: VideoProjectStep,
  shots: readonly VideoShotState[],
): VideoShotState[] {
  const kinds = lookupKinds(step);
  return kinds === undefined ? [] : shots.filter((shot) => kinds.includes(shot.kind));
}

export function isShotFinished(shot: VideoShotState): boolean {
  return shot.kind === VideoShotKind.DRAWN || VIDEO_SHOT_DONE_STATUSES.includes(shot.status);
}

export function isStepComplete(step: VideoProjectStep, shots: readonly VideoShotState[]): boolean {
  return lookupKinds(step) === undefined ? false : shotsOfStep(step, shots).every(isShotFinished);
}

/** Every state a shot may be in just before it moves to `to`. */
export function shotStatusesThatMoveTo(to: VideoShotStatus): VideoShotStatus[] {
  return (Object.keys(VIDEO_SHOT_TRANSITIONS) as VideoShotStatus[]).filter((from) =>
    canMoveShot(from, to),
  );
}
