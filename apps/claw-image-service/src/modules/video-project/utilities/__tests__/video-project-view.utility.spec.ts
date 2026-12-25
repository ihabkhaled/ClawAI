import {
  VideoProjectStatus,
  VideoProjectStep,
  VideoShotKind,
  VideoShotStatus,
} from '../../../../generated/prisma';
import type { VideoProjectWithShots } from '../../types/video-project-store.types';
import { toProjectView } from '../video-project-view.utility';

const row = (
  kind: VideoShotKind,
  sceneId: string,
  status: VideoShotStatus,
  errorCode: string | null = null,
) =>
  ({
    id: `${kind}-${sceneId}`,
    kind,
    sceneId,
    status,
    errorCode,
    outputFileId: 'f',
    position: 0,
  }) as never;

function project(shots: unknown[], overrides: Record<string, unknown> = {}): VideoProjectWithShots {
  return {
    id: 'p1',
    kind: 'FILMED',
    status: VideoProjectStatus.COMPLETED,
    step: VideoProjectStep.CHECK,
    payer: 'CREDIT',
    captions: true,
    outputFileId: 'final',
    outputMs: 10_000,
    targetSeconds: 10,
    height: 720,
    language: 'en',
    title: null,
    errorCode: null,
    quotedMicroUsd: 1_000_000,
    chargedMicroUsd: 1_000_000,
    spec: {
      version: 1,
      look: 'FILMED',
      best: false,
      storyboard: { language: 'en', shots: [{ id: 's1', seconds: 5, prompt: 'p' }] },
      voiceText: 'Hello there',
      musicPrompt: 'calm',
      units: { shots: [], pictures: [], voice: null, music: null },
      vendorLines: {},
    },
    shots,
    ...overrides,
  } as unknown as VideoProjectWithShots;
}

const clip = row(VideoShotKind.FILMED, 's1', VideoShotStatus.SETTLED);
const stepOf = (view: ReturnType<typeof toProjectView>, key: string) =>
  view.steps.find((step) => step.key === key)?.status;

describe('toProjectView', () => {
  it('has no pictures step: pictures are not part of a video project', () => {
    const view = toProjectView(project([clip]), null);
    expect(view.steps.map((step) => step.key)).toEqual([
      'storyboard',
      'voice',
      'music',
      'shots',
      'assemble',
      'check',
    ]);
  });

  it('shows captions only when a voice was really made', () => {
    const made = row(VideoShotKind.VOICE, 'voice', VideoShotStatus.SETTLED);
    expect(toProjectView(project([clip, made]), null).hasCaptions).toBe(true);
    const lost = row(VideoShotKind.VOICE, 'voice', VideoShotStatus.SKIPPED, 'UNAVAILABLE');
    expect(toProjectView(project([clip, lost]), null).hasCaptions).toBe(false);
  });

  it('says plainly that a voice or music that was asked for and could not be made failed, and that the video finished', () => {
    const lostVoice = row(VideoShotKind.VOICE, 'voice', VideoShotStatus.SKIPPED, 'UNAVAILABLE');
    const lostMusic = row(
      VideoShotKind.MUSIC,
      'music',
      VideoShotStatus.SKIPPED,
      'VENDOR_STATE_UNKNOWN',
    );
    const view = toProjectView(project([clip, lostVoice, lostMusic]), null);
    expect(stepOf(view, 'voice')).toBe('failed');
    expect(stepOf(view, 'music')).toBe('failed');
    expect(view.status).toBe('completed');
    expect(view.videoFileId).toBe('final');
  });

  it('carries the stored voice notice instead of a voice step, and none for an older project', () => {
    const old = project([clip]);
    expect(toProjectView(old, null).notice).toBeUndefined();
    const spec = { ...(old.spec as object), voiceText: null, voiceNotice: 'voiceNotMade' };
    const view = toProjectView(project([clip], { spec }), null);
    expect(view.notice).toBe('voiceNotMade');
    expect(stepOf(view, 'voice')).toBeUndefined();
  });

  it('shows a step that was never asked for as skipped, and a stopped one as skipped too', () => {
    const stopped = row(VideoShotKind.MUSIC, 'music', VideoShotStatus.SKIPPED, 'STOPPED');
    const view = toProjectView(project([clip, stopped]), null);
    expect(stepOf(view, 'voice')).toBe('skipped');
    expect(stepOf(view, 'music')).toBe('skipped');
  });
});
