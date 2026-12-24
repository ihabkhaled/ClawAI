import { type MotionSpec, motionSpecSchema } from '../types/motion-spec.port';
import type { DirectorAsset, ParseContext } from '../types/video-director.types';
import { collectStrings, isPlainText } from '../utilities/clean-text.utility';

const idsOf = (assets: readonly DirectorAsset[], kind: DirectorAsset['kind']): Set<string> =>
  new Set(assets.filter((asset) => asset.kind === kind).map((asset) => asset.id));

/** What our own limits add to the shared MotionSpec form: sizes, ids we own, plain text, spoken length. */
export const motionLimitIssues = (spec: MotionSpec, context: ParseContext): string[] => {
  const { limits } = context;
  const issues: string[] = [];
  const wantedShape: string = context.shape;
  if (spec.shape !== wantedShape) issues.push(`shape must be ${wantedShape}`);
  if (spec.scenes.length > limits.maxScenes) issues.push(`at most ${limits.maxScenes} scenes`);
  const ids = spec.scenes.map((scene) => scene.id);
  if (new Set(ids).size !== ids.length) issues.push('scene ids must be different');
  const total = spec.scenes.reduce((sum, scene) => sum + scene.seconds, 0);
  if (total > limits.maxTotalSeconds) {
    issues.push(`scenes add up to ${total} s, the most is ${limits.maxTotalSeconds} s`);
  }
  const pictures = idsOf(context.assets, 'picture');
  const videos = idsOf(context.assets, 'video');
  const audios = idsOf(context.assets, 'audio');
  for (const [index, scene] of spec.scenes.entries()) {
    const where = `scenes.${index}`;
    if (scene.assetId !== undefined) {
      const allowed = scene.kind === 'clip' ? videos : pictures;
      if (!allowed.has(scene.assetId))
        issues.push(`${where}.assetId is not one of the given files`);
    }
    if (scene.say !== undefined) {
      if (!context.voice) issues.push(`${where}.say: no voice was asked, leave it out`);
      else if (scene.say.length > limits.maxSayCharsPerSecond * scene.seconds) {
        issues.push(`${where}.say: too many characters for ${scene.seconds} s`);
      }
    }
    if ((scene.items?.length ?? 0) > limits.maxItems) issues.push(`${where}.items: too many`);
    const shown = [scene.heading, scene.body, ...(scene.items ?? [])];
    if (shown.some((value) => (value?.length ?? 0) > limits.maxTextChars)) {
      issues.push(`${where}: heading, body and items must be short`);
    }
  }
  if (spec.voiceAssetId !== undefined && !audios.has(spec.voiceAssetId)) {
    issues.push('voiceAssetId is not one of the given files');
  }
  if (spec.musicAssetId !== undefined && !audios.has(spec.musicAssetId)) {
    issues.push('musicAssetId is not one of the given files');
  }
  if (collectStrings(spec).some((value) => !isPlainText(value))) {
    issues.push('text must be plain: no links, paths, tags, code or hidden characters');
  }
  return issues;
};

export { motionSpecSchema };
