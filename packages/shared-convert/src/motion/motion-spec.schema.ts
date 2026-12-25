/* oxlint-disable security/detect-object-injection -- the scene kind is a closed enum, so it only names a rule of our own table */
import { z } from 'zod';

import {
  MOTION_ASSET_ID_MAX,
  MOTION_ASSET_ID_PATTERN,
  MOTION_CEILING_SCENES,
  MOTION_CEILING_TEXT,
  MOTION_CEILING_TOTAL_SECONDS,
  MOTION_CHART_LABEL_LETTERS,
  MOTION_CHART_POINTS_MAX,
  MOTION_CHART_POINTS_MIN,
  MOTION_CHART_VALUE_ABS_MAX,
  MOTION_FPS,
  MOTION_HEIGHTS,
  MOTION_ICON_PATTERN,
  MOTION_ID_PATTERN,
  MOTION_LANGUAGE_PATTERN,
  MOTION_MAX_ITEM_LETTERS,
  MOTION_MAX_ITEMS,
  MOTION_MAX_VALUE_LETTERS,
  MOTION_SCENE_SECONDS_MAX,
  MOTION_SCENE_SECONDS_MIN,
  MOTION_VERSION,
} from './motion.constants';
import {
  MotionChartType,
  MotionMove,
  MotionSceneKind,
  MotionShape,
  MotionStyle,
} from './motion.enums';

const assetId = z.string().min(1).max(MOTION_ASSET_ID_MAX).regex(MOTION_ASSET_ID_PATTERN);
const sceneText = z.string().min(1).max(MOTION_CEILING_TEXT);
const literalOf = <T extends number>(
  values: readonly T[],
): z.ZodUnion<[z.ZodLiteral<T>, z.ZodLiteral<T>]> =>
  z.union(values.map((value) => z.literal(value)) as [z.ZodLiteral<T>, z.ZodLiteral<T>]);

export const motionChartSchema = z
  .strictObject({
    type: z.enum(MotionChartType),
    labels: z
      .array(z.string().min(1).max(MOTION_CHART_LABEL_LETTERS))
      .min(MOTION_CHART_POINTS_MIN)
      .max(MOTION_CHART_POINTS_MAX),
    values: z
      .array(z.number().finite().min(-MOTION_CHART_VALUE_ABS_MAX).max(MOTION_CHART_VALUE_ABS_MAX))
      .min(MOTION_CHART_POINTS_MIN)
      .max(MOTION_CHART_POINTS_MAX),
  })
  .refine((chart) => chart.labels.length === chart.values.length, {
    message: 'chart labels and values differ in length',
  });

const KIND_NEEDS: Readonly<Record<MotionSceneKind, (scene: SceneFields) => boolean>> = {
  [MotionSceneKind.Title]: (scene) => scene.heading !== undefined,
  [MotionSceneKind.Text]: (scene) => scene.body !== undefined,
  [MotionSceneKind.Picture]: (scene) => scene.assetId !== undefined,
  [MotionSceneKind.PictureText]: (scene) =>
    scene.assetId !== undefined && (scene.heading !== undefined || scene.body !== undefined),
  [MotionSceneKind.List]: (scene) => (scene.items?.length ?? 0) >= 1,
  [MotionSceneKind.Quote]: (scene) => scene.body !== undefined,
  [MotionSceneKind.Chart]: (scene) => scene.chart !== undefined,
  [MotionSceneKind.Number]: (scene) => scene.value !== undefined,
  [MotionSceneKind.Steps]: (scene) => (scene.items?.length ?? 0) >= 1,
  [MotionSceneKind.Compare]: (scene) => (scene.items?.length ?? 0) >= 2,
  [MotionSceneKind.Logo]: (scene) => scene.assetId !== undefined,
  [MotionSceneKind.Clip]: (scene) => scene.assetId !== undefined,
  [MotionSceneKind.End]: () => true,
};

interface SceneFields {
  heading?: string;
  body?: string;
  items?: string[];
  value?: string;
  chart?: z.infer<typeof motionChartSchema>;
  assetId?: string;
}

export const sceneHasWhatItNeeds = (kind: MotionSceneKind, scene: SceneFields): boolean =>
  KIND_NEEDS[kind](scene);

export const motionSceneSchema = z
  .strictObject({
    id: z.string().regex(MOTION_ID_PATTERN),
    seconds: z.number().int().min(MOTION_SCENE_SECONDS_MIN).max(MOTION_SCENE_SECONDS_MAX),
    kind: z.enum(MotionSceneKind),
    heading: sceneText.max(MOTION_MAX_ITEM_LETTERS).optional(),
    body: sceneText.optional(),
    items: z.array(sceneText.max(MOTION_MAX_ITEM_LETTERS)).min(1).max(MOTION_MAX_ITEMS).optional(),
    value: z.string().min(1).max(MOTION_MAX_VALUE_LETTERS).optional(),
    chart: motionChartSchema.optional(),
    assetId: assetId.optional(),
    move: z.enum(MotionMove),
    say: sceneText.optional(),
    // The emoji that shows the scene's own subject. A wrong one is dropped, never a reason to lose the video.
    icon: z.string().regex(MOTION_ICON_PATTERN).optional().catch(undefined),
  })
  .refine((scene) => sceneHasWhatItNeeds(scene.kind, scene), {
    message: 'scene lacks what its kind needs',
  });

export const motionSpecSchema = z
  .strictObject({
    version: z.literal(MOTION_VERSION),
    shape: z.enum(MotionShape),
    height: literalOf(MOTION_HEIGHTS),
    fps: literalOf(MOTION_FPS),
    style: z.enum(MotionStyle),
    language: z.string().regex(MOTION_LANGUAGE_PATTERN),
    scenes: z.array(motionSceneSchema).min(1).max(MOTION_CEILING_SCENES),
    voiceAssetId: assetId.optional(),
    musicAssetId: assetId.optional(),
    captions: z.boolean(),
  })
  .refine((spec) => new Set(spec.scenes.map((scene) => scene.id)).size === spec.scenes.length, {
    message: 'scene ids repeat',
  })
  .refine(
    (spec) =>
      spec.scenes.reduce((sum, scene) => sum + scene.seconds, 0) <= MOTION_CEILING_TOTAL_SECONDS,
    { message: 'storyboard is too long' },
  );
