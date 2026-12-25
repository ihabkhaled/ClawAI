import {
  VideoProjectKind,
  VideoProjectStatus,
  VideoProjectStep,
  type VideoShot,
  VideoShotKind,
  VideoShotStatus,
} from '../../../generated/prisma';
import {
  MS_PER_SECOND,
  MUSIC_SCENE_ID,
  VIDEO_END_CODES,
  VOICE_SCENE_ID,
} from '../constants/video-project-runtime.constants';
import { VIDEO_PROJECT_STEP_ORDER } from '../constants/video-project.constants';
import { CARD_ERROR_OF, CARD_STATUS_OF } from '../constants/video-project-view.constants';
import type { StoredVideoPlan } from '../types/video-project-plan.types';
import type { VideoProjectWithShots } from '../types/video-project-store.types';
import type {
  CardErrorCode,
  CardKind,
  CardStepKey,
  CardStepStatus,
  VideoProjectView,
} from '../types/video-project-view.types';
import { clipRowOf } from './video-project-compose-spec.utility';
import { lookupOptional } from './video-project-lookup.utility';
import { progressPercent } from './video-project-progress.utility';
import { isTerminalProject } from './video-project-transitions.utility';

export function cardErrorOf(code: string | null): CardErrorCode | null {
  return code === null || code === VIDEO_END_CODES.STOPPED || code === 'EXPIRED'
    ? null
    : (lookupOptional(CARD_ERROR_OF, code) ?? 'unknown');
}

function shotStatus(row: VideoShot | undefined): CardStepStatus {
  if (row === undefined) return 'pending';
  switch (row.status) {
    case VideoShotStatus.PENDING:
      return 'pending';
    case VideoShotStatus.HELD:
    case VideoShotStatus.RUNNING:
      return 'running';
    case VideoShotStatus.STORED:
    case VideoShotStatus.SETTLED:
      return 'done';
    case VideoShotStatus.FAILED:
      return 'failed';
    case VideoShotStatus.SKIPPED:
      return 'skipped';
  }
}

function singleRowStatus(
  shots: readonly VideoShot[],
  kind: VideoShotKind,
  sceneId: string,
  asked: boolean,
): CardStepStatus {
  const row = shots.find((shot) => shot.kind === kind && shot.sceneId === sceneId);
  if (!asked || row === undefined) return 'skipped';
  // A voice or music that was asked for and could not be made is said so (failed); the video still finished without it.
  const gaveUp =
    row.status === VideoShotStatus.SKIPPED &&
    row.errorCode !== null &&
    row.errorCode !== VIDEO_END_CODES.STOPPED;
  return gaveUp ? 'failed' : shotStatus(row);
}

function stepAt(project: VideoProjectWithShots, step: VideoProjectStep): CardStepStatus {
  if (project.status === VideoProjectStatus.COMPLETED) return 'done';
  const here = VIDEO_PROJECT_STEP_ORDER.indexOf(project.step);
  const that = VIDEO_PROJECT_STEP_ORDER.indexOf(step);
  if (that < here) return 'done';
  if (that > here) return 'pending';
  if (project.status === VideoProjectStatus.FAILED) return 'failed';
  return project.status === VideoProjectStatus.RUNNING ? 'running' : 'pending';
}

function sceneIdsOf(plan: StoredVideoPlan): string[] {
  const { storyboard } = plan;
  return 'shots' in storyboard ? storyboard.shots.map((shot) => shot.id) : [];
}

function filmedShotViews(
  project: VideoProjectWithShots,
  plan: StoredVideoPlan,
): VideoProjectView['shots'] {
  const terminal = isTerminalProject(project.status);
  return sceneIdsOf(plan).map((sceneId) => {
    const filmed = project.shots.find(
      (shot) => shot.kind === VideoShotKind.FILMED && shot.sceneId === sceneId,
    );
    const drawn = project.shots.find(
      (shot) => shot.kind === VideoShotKind.DRAWN && shot.sceneId === sceneId,
    );
    const drawnInstead = drawn !== undefined;
    const row = drawnInstead ? drawn : filmed;
    const status = shotStatus(row);
    const sourceHeight =
      !drawnInstead &&
      filmed?.outputFileId !== undefined &&
      filmed.outputFileId !== null &&
      filmed.height !== null
        ? filmed.height
        : undefined;
    return {
      id: sceneId,
      status,
      ...(sourceHeight === undefined ? {} : { sourceHeight }),
      ...(drawnInstead ? { drawnInstead: true } : {}),
      canRetry: terminal && (status === 'failed' || drawnInstead),
    };
  });
}

function shotsStep(
  project: VideoProjectWithShots,
  plan: StoredVideoPlan,
): VideoProjectView['steps'][number] {
  const ids = sceneIdsOf(plan);
  if (ids.length === 0) return { key: 'shots', status: 'skipped' };
  const finished = ids.filter((id) => clipRowOf(project.shots, id) !== undefined).length;
  if (finished === ids.length) return { key: 'shots', status: 'done', percent: 100 };
  const base = stepAt(project, VideoProjectStep.SHOTS);
  return {
    key: 'shots',
    status: base,
    ...(base === 'running' ? { percent: Math.floor((finished / ids.length) * 100) } : {}),
  };
}

/** One step for all pictures; a video that planned none has none. A failed picture shows the step as failed. */
function picturesStep(shots: readonly VideoShot[]): VideoProjectView['steps'] {
  const rows = shots.filter((shot) => shot.kind === VideoShotKind.PICTURE);
  if (rows.length === 0) return [];
  const states = rows.map((row) => shotStatus(row));
  const status: CardStepStatus =
    (['running', 'pending', 'failed', 'skipped'] as const).find((state) =>
      states.includes(state),
    ) ?? 'done';
  return [{ key: 'pictures', status: status === 'skipped' ? 'failed' : status }];
}

export function buildSteps(
  project: VideoProjectWithShots,
  plan: StoredVideoPlan,
): VideoProjectView['steps'] {
  const asked = (kind: VideoShotKind): boolean => project.shots.some((shot) => shot.kind === kind);
  const voice = singleRowStatus(
    project.shots,
    VideoShotKind.VOICE,
    VOICE_SCENE_ID,
    asked(VideoShotKind.VOICE),
  );
  const music = singleRowStatus(
    project.shots,
    VideoShotKind.MUSIC,
    MUSIC_SCENE_ID,
    asked(VideoShotKind.MUSIC),
  );
  return [
    { key: 'storyboard' as CardStepKey, status: 'done' },
    ...picturesStep(project.shots),
    // A voice that was never going to be made has a notice instead of a step that says "not needed".
    ...(plan.voiceNotice === undefined ? [{ key: 'voice' as const, status: voice }] : []),
    { key: 'music', status: music },
    shotsStep(project, plan),
    { key: 'assemble', status: stepAt(project, VideoProjectStep.ASSEMBLE) },
    { key: 'check', status: stepAt(project, VideoProjectStep.CHECK) },
  ];
}

function cardKind(kind: VideoProjectKind): CardKind {
  return kind === VideoProjectKind.DRAWN ? 'drawn' : 'filmed';
}

/** The row of a project as the card reads it. A free video shows no price; the card says "Included in your plan". */
export function toProjectView(
  project: VideoProjectWithShots,
  queuePosition: number | null,
): VideoProjectView {
  const plan = project.spec as unknown as StoredVideoPlan;
  const isFree = project.payer === 'PLAN_FREE_COUNT' || project.payer === 'NONE';
  const done = project.status === VideoProjectStatus.COMPLETED && project.outputFileId !== null;
  // Captions come from the spoken text and the real length of the voice that was made: no voice, no captions.
  const voiceMade = project.shots.some(
    (shot) => shot.kind === VideoShotKind.VOICE && shot.status === VideoShotStatus.SETTLED,
  );
  const hasCaptions = project.captions && plan.voiceText !== null && voiceMade;
  return {
    id: project.id,
    ...(project.title === null ? {} : { title: project.title }),
    kind: cardKind(project.kind),
    status: CARD_STATUS_OF[project.status],
    steps: buildSteps(project, plan),
    ...(plan.voiceNotice === undefined ? {} : { notice: plan.voiceNotice }),
    shots: filmedShotViews(project, plan),
    queuePosition: project.status === VideoProjectStatus.QUEUED ? queuePosition : null,
    price: isFree ? null : { micros: project.quotedMicroUsd, isEstimate: false },
    errorCode:
      project.status === VideoProjectStatus.FAILED || project.status === VideoProjectStatus.STOPPED
        ? cardErrorOf(project.errorCode)
        : null,
    final: done
      ? {
          height: project.height,
          seconds: Math.max(
            1,
            Math.round((project.outputMs ?? project.targetSeconds * MS_PER_SECOND) / MS_PER_SECOND),
          ),
        }
      : null,
    ...(hasCaptions && project.language !== null ? { captionsLanguage: project.language } : {}),
    videoFileId: done ? project.outputFileId : null,
    hasCaptions: hasCaptions && done,
    progressPercent: progressPercent(project, project.shots),
  };
}
