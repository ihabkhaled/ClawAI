import { type VideoShot, VideoShotKind, VideoShotStatus } from '../../../generated/prisma';
import { VideoStepKind } from '../../video-quote/video-quote.enums';
import type { EndedStep } from '../../video-quote/video-quote.types';
import { MUSIC_SCENE_ID, VOICE_SCENE_ID } from '../constants/video-project-runtime.constants';
import type { StoredVideoPlan } from '../types/video-project-plan.types';
import { lookupOptional } from './video-project-lookup.utility';

/**
 * A row made from the kept shot of an earlier project: finished the moment it was made, the vendor was never called
 * for it here, so the user is not charged for it again.
 */
export function isReusedRow(
  shot: Pick<VideoShot, 'status' | 'vendorCalledAt' | 'outputFileId'>,
): boolean {
  return (
    shot.status === VideoShotStatus.SETTLED &&
    shot.vendorCalledAt === null &&
    shot.outputFileId !== null
  );
}

function rowOf(
  shots: readonly VideoShot[],
  kind: VideoShotKind,
  sceneId: string,
): VideoShot | undefined {
  return shots.find((shot) => shot.kind === kind && shot.sceneId === sceneId);
}

/**
 * The pay-as-you-go request id of every clip this project paid for, as the seam names its holds
 * (`video-shot:<request id>`). A reused row was paid by an earlier project and is not named here.
 */
export function chargedRequestIds(shots: readonly VideoShot[]): string[] {
  return shots
    .filter(
      (shot) =>
        shot.kind === VideoShotKind.FILMED &&
        shot.status === VideoShotStatus.SETTLED &&
        !isReusedRow(shot),
    )
    .map((shot) => shotMoneyRequestId(shot));
}

/** The request id the runner gives the seam for one try of one shot (stable across a restart). */
export function shotRequestId(shot: Pick<VideoShot, 'id' | 'rung' | 'remakes'>): string {
  return `${shot.id}:${String(shot.rung)}:${String(shot.remakes)}`;
}

export function shotMoneyRequestId(shot: Pick<VideoShot, 'id' | 'rung' | 'remakes'>): string {
  return `video-shot:${shotRequestId(shot)}`;
}

function stateOf(row: VideoShot | undefined): EndedStep['state'] {
  if (row === undefined) return 'HELD';
  if (row.status === VideoShotStatus.SETTLED) return 'SETTLED';
  if (row.status === VideoShotStatus.RUNNING && row.vendorCalledAt !== null) return 'IN_FLIGHT';
  return 'HELD';
}

/** The steps of a project in the shape `planVideoEnd` reads. Charges are not known here (auth prices them). */
export function endedSteps(plan: StoredVideoPlan, shots: readonly VideoShot[]): EndedStep[] {
  const vendor = (ref: string): number => lookupOptional(plan.vendorLines, ref) ?? 0;
  const steps: EndedStep[] = plan.units.shots.map((unit) => {
    const row = rowOf(shots, VideoShotKind.FILMED, unit.ref);
    return {
      stepId: unit.ref,
      kind: VideoStepKind.SHOT,
      state: stateOf(row),
      chargedMicro: 0,
      heldMicro: 0,
      vendorMicro: row !== undefined && isReusedRow(row) ? 0 : vendor(unit.ref),
    };
  });
  if (plan.units.voice !== null) {
    steps.push({
      stepId: plan.units.voice.ref,
      kind: VideoStepKind.VOICE,
      state: stateOf(rowOf(shots, VideoShotKind.VOICE, VOICE_SCENE_ID)),
      chargedMicro: 0,
      heldMicro: 0,
      vendorMicro: vendor(plan.units.voice.ref),
    });
  }
  if (plan.units.music !== null) {
    steps.push({
      stepId: plan.units.music.ref,
      kind: VideoStepKind.MUSIC,
      state: stateOf(rowOf(shots, VideoShotKind.MUSIC, MUSIC_SCENE_ID)),
      chargedMicro: 0,
      heldMicro: 0,
      vendorMicro: vendor(plan.units.music.ref),
    });
  }
  return steps;
}
