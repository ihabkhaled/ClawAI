import { NO_VOICE_ISSUE } from '../constants/video-director.constants';
import type { MotionSpec } from '../types/motion-spec.port';
import type { DirectorRequest, Storyboard } from '../types/video-director.types';

function partsOf(storyboard: Storyboard): { say?: string | undefined }[] {
  return 'shots' in storyboard ? storyboard.shots : storyboard.scenes;
}

function spokenCount(storyboard: Storyboard): number {
  return partsOf(storyboard).filter((part) => (part.say?.trim() ?? '') !== '').length;
}

function pictureCount(storyboard: Storyboard): number {
  return 'scenes' in storyboard
    ? new Set(storyboard.scenes.flatMap((scene) => scene.icon ?? [])).size
    : 0;
}

/**
 * The one thing worth a second model call: the voice the user asked for. Pictures never are; a repeated one is
 * dropped here and a missing one is left to the renderer.
 */
export function storyboardGaps(request: DirectorRequest, storyboard: Storyboard): string[] {
  return request.voice && spokenCount(storyboard) === 0 ? [NO_VOICE_ISSUE] : [];
}

/** Spoken lines first, then different pictures; on a tie the newer answer. */
export function betterStoryboard(older: Storyboard, newer: Storyboard): Storyboard {
  const gain = spokenCount(newer) - spokenCount(older) || pictureCount(newer) - pictureCount(older);
  return gain < 0 ? older : newer;
}

/** Two scenes about different things never keep the same picture: the first keeps it, the later shows words. */
export function withoutRepeatedPictures(storyboard: Storyboard): Storyboard {
  if (!('scenes' in storyboard)) return storyboard;
  const topics = new Map<string, string>();
  const scenes = storyboard.scenes.map((scene): MotionSpec['scenes'][number] => {
    if (scene.icon === undefined) return scene;
    const topic = (scene.heading ?? scene.body ?? '').trim().toLocaleLowerCase();
    const first = topics.get(scene.icon);
    if (first === undefined) topics.set(scene.icon, topic);
    if (first === undefined || first === topic) return scene;
    const { icon: _repeated, ...words } = scene;
    return words;
  });
  return { ...storyboard, scenes };
}
