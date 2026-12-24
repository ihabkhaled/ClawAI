import type { MotionDeps, SceneDrawingView } from './motion.types';
import { applyDigits, detectDigits, textsOfScene } from './scenes/scene-digits.utility';
import type { DigitSystem } from './scenes/scene.types';
import { MS_PER_SECOND } from './motion.constants';
import { ArtName, drawScene, PictureFit, SCENE_SHAPES, SCENE_STYLES, subjectOf } from './scenes';
import { DEFAULT_MOTION_STYLE_ID, getStyle, parseStyleId } from './styles';

function sceneStyle(style: string): (typeof SCENE_STYLES)[number] {
  return SCENE_STYLES.find((known) => known === style) ?? SCENE_STYLES[0];
}

function digitSystem(value: string | undefined): DigitSystem {
  return value === 'arab' || value === 'arabext' ? value : 'latn';
}

function sceneShape(shape: string): (typeof SCENE_SHAPES)[number] {
  return SCENE_SHAPES.find((known) => known === shape) ?? SCENE_SHAPES[0];
}

/** The one place that names the scene drawer (scenes folder) and the style table (styles folder). */
export const MOTION_DEPS: MotionDeps = {
  drawScene: (scene, request): SceneDrawingView => {
    const drawing = drawScene(scene, {
      style: sceneStyle(request.style),
      language: request.language,
      shape: sceneShape(request.shape),
      height: request.height,
      frame: request.frame,
      bottomReserve: request.bottomReserve,
      digits: digitSystem(request.digits),
      progress: request.progress,
      subject: Object.values(ArtName).find((name) => name === request.subject),
    });
    return {
      background: drawing.background,
      ambient: drawing.ambient,
      layers: drawing.layers,
      art: drawing.art,
      pictures: drawing.pictures.map((slot) => ({
        assetId: slot.assetId,
        box: slot.box,
        fit: slot.fit === PictureFit.COVER ? 'cover' : 'contain',
        cornerRadius: slot.cornerRadius,
        video: slot.video,
        slowZoom: slot.slowZoom,
      })),
    };
  },
  captionLook: (style) => getStyle(parseStyleId(style) ?? DEFAULT_MOTION_STYLE_ID).captions,
  introColour: (style) =>
    getStyle(parseStyleId(style) ?? DEFAULT_MOTION_STYLE_ID).colours.background,
  entranceLook: (style) => {
    const { enterMs, stagger, slideDistance } = getStyle(
      parseStyleId(style) ?? DEFAULT_MOTION_STYLE_ID,
    ).motion;
    return { enterSec: enterMs / MS_PER_SECOND, staggerSec: stagger, slide: slideDistance };
  },
  digitsOf: (scenes, language) =>
    detectDigits(
      scenes.flatMap((scene) => [...textsOfScene(scene), scene.say ?? '']),
      language,
    ),
  subjectOf,
  localise: (text, digits) => applyDigits(text, digitSystem(digits)),
};
