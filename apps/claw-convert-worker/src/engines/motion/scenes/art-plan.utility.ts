import { artChoices, subjectOf } from './art.utility';
import { ART_KINDS } from './scene.constants';
import type { ArtName } from './scene.enums';
import type { SceneInput } from './scene.types';
import { cleanText } from './scene-text.utility';

/** What a scene is about: its heading, or else its words. Scenes that say the same may share a picture. */
function topicOf(scene: SceneInput): string {
  const heading = cleanText(scene.heading);
  const items = Array.isArray(scene.items) ? scene.items.map((item) => cleanText(item)) : [];
  const text = heading === '' ? [cleanText(scene.body), ...items].join(' ') : heading;
  return text.trim().toLocaleLowerCase();
}

/**
 * The picture of each scene of a video, by scene id. One picture never stands for two subjects: a scene takes
 * the first of its own choices that no other subject has, then the video's subject if that is still free, and
 * otherwise shows its words alone (no picture is better than the wrong one).
 */
export function picturesOf(scenes: readonly SceneInput[]): ReadonlyMap<string, string> {
  const subject: ArtName | undefined = subjectOf(scenes);
  const taken = new Map<string, string>();
  const chosen = new Map<string, string>();
  const drawn = scenes.filter((scene) => ART_KINDS.has(scene.kind));
  const give = (scene: SceneInput, choices: readonly string[]): void => {
    const topic = topicOf(scene);
    const picture = choices.find((choice) => (taken.get(choice) ?? topic) === topic);
    if (picture !== undefined) {
      taken.set(picture, topic);
      chosen.set(scene.id, picture);
    }
  };
  // Every scene's own picture first, so a scene that names nothing cannot take it away.
  for (const scene of drawn) {
    give(scene, artChoices(scene, subject));
  }
  for (const scene of drawn) {
    // A sensitive scene has no subject either: `subjectOf` is then undefined for the whole video.
    if (!chosen.has(scene.id) && subject !== undefined) {
      give(scene, [subject]);
    }
  }
  return chosen;
}
