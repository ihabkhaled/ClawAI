import { LANDSCAPE_RATIO, SPLIT_SHARE } from './scene-internal.constants';
import { PictureFit, SceneWarning, TextAlign } from './scene.enums';
import type { Box, DrawContext, PictureSlot, SceneInput, ScenePart } from './scene.types';
import { drawScrim } from './scene-background.utility';
import { bodyBlock, headingBlock, textsOf } from './scene-blocks.utility';
import { flow, startX, typeScale } from './scene-layout.utility';
import { WHITE } from './scene.constants';
import { drawTitle } from './draw-words.scenes';

function assetOf(scene: SceneInput): string | undefined {
  const id = scene.assetId?.trim();
  return id === undefined || id === '' ? undefined : id;
}

function slot(
  id: string,
  assetId: string,
  box: Box,
  extra: Partial<Pick<PictureSlot, 'fit' | 'cornerRadius' | 'video' | 'slowZoom'>>,
): PictureSlot {
  return {
    id,
    assetId,
    box,
    fit: extra.fit ?? PictureFit.COVER,
    cornerRadius: extra.cornerRadius ?? 0,
    video: extra.video ?? false,
    slowZoom: extra.slowZoom ?? false,
  };
}

function missing(ctx: DrawContext, scene: SceneInput): ScenePart {
  ctx.warnings.add(SceneWarning.PICTURE_MISSING);
  return drawTitle(ctx, scene);
}

/** Words over a picture sit at the top, away from the captions the assembler burns at the bottom. */
function overlay(ctx: DrawContext, scene: SceneInput): ScenePart['layers'] {
  const { heading, body } = textsOf(scene);
  if (heading === '' && body === '') {
    return [];
  }
  const { frame } = ctx;
  const k = typeScale(ctx);
  const area = {
    x: frame.safe.x,
    y: frame.safe.y,
    width: frame.safe.width,
    height: frame.height * 0.34,
  };
  const placed = flow(
    ctx,
    area,
    [
      { ...headingBlock(ctx, heading, 8.6 * k, WHITE), maxShare: 0.6 },
      { ...bodyBlock(ctx, body, 4.6 * k, { fill: WHITE, gap: 1.6 * frame.unit, maxShare: 0.5 }) },
    ],
    { vertical: 'top', align: TextAlign.START },
  );
  // Under a caption the picture is darkened too, so the band and the words on a bright photo stay readable.
  const captionRoom = frame.height - (frame.safe.y + frame.safe.height);
  const bottom =
    captionRoom > frame.margin * 1.5
      ? [drawScrim(ctx, 'bottom', Math.min(0.5, captionRoom / frame.height + 0.12), 'scrim-bottom')]
      : [];
  return [drawScrim(ctx, 'top', 0.46, 'scrim-top'), ...bottom, ...placed.layers];
}

/** A stored picture over the whole frame, with a slow zoom and the words on top. */
export function drawPicture(ctx: DrawContext, scene: SceneInput): ScenePart {
  const assetId = assetOf(scene);
  if (assetId === undefined) {
    return missing(ctx, scene);
  }
  const { width, height } = ctx.frame;
  return {
    pictures: [slot('picture', assetId, { x: 0, y: 0, width, height }, { slowZoom: true })],
    layers: overlay(ctx, scene),
  };
}

/** A filmed clip over the whole frame, with the words on top. */
export function drawClip(ctx: DrawContext, scene: SceneInput): ScenePart {
  const assetId = assetOf(scene);
  if (assetId === undefined) {
    return missing(ctx, scene);
  }
  const { width, height } = ctx.frame;
  return {
    pictures: [slot('clip', assetId, { x: 0, y: 0, width, height }, { video: true })],
    layers: overlay(ctx, scene),
  };
}

/** The picture beside the words in a wide frame, above them in a tall or square one. */
export function drawPictureText(ctx: DrawContext, scene: SceneInput): ScenePart {
  const assetId = assetOf(scene);
  if (assetId === undefined) {
    return missing(ctx, scene);
  }
  const { heading, body } = textsOf(scene);
  const { unit, safe, width, height } = ctx.frame;
  const wide = width >= height * LANDSCAPE_RATIO;
  const gap = 4 * unit;
  const pictureWidth = wide ? safe.width * SPLIT_SHARE : safe.width;
  const pictureHeight = wide ? safe.height : safe.height * SPLIT_SHARE;
  const pictureBox: Box = {
    x: startX(ctx, safe, 0, pictureWidth),
    y: safe.y,
    width: pictureWidth,
    height: pictureHeight,
  };
  const textArea: Box = wide
    ? {
        x: startX(ctx, safe, pictureWidth + gap, safe.width - pictureWidth - gap),
        y: safe.y,
        width: safe.width - pictureWidth - gap,
        height: safe.height,
      }
    : {
        x: safe.x,
        y: safe.y + pictureHeight + gap,
        width: safe.width,
        height: safe.height - pictureHeight - gap,
      };
  const placed = flow(
    ctx,
    textArea,
    [
      headingBlock(ctx, heading === '' ? body : heading, 8.4 * typeScale(ctx)),
      bodyBlock(ctx, heading === '' ? '' : body, 4.8 * typeScale(ctx)),
    ],
    { vertical: 'middle', align: TextAlign.START },
  );
  return {
    pictures: [
      slot('picture', assetId, pictureBox, {
        cornerRadius: ctx.palette.radius * unit,
        slowZoom: true,
      }),
    ],
    layers: placed.layers,
  };
}

/** A logo, shown whole in the middle, with the name under it. Without a logo the name itself is drawn. */
export function drawLogo(ctx: DrawContext, scene: SceneInput): ScenePart {
  const assetId = assetOf(scene);
  if (assetId === undefined) {
    return missing(ctx, scene);
  }
  const { heading, body } = textsOf(scene);
  const { unit, safe } = ctx.frame;
  const logoBox: Box = {
    x: safe.x + safe.width * 0.2,
    y: safe.y + safe.height * 0.1,
    width: safe.width * 0.6,
    height: safe.height * 0.5,
  };
  const area: Box = {
    x: safe.x,
    y: logoBox.y + logoBox.height + 3 * unit,
    width: safe.width,
    height: safe.y + safe.height - (logoBox.y + logoBox.height + 3 * unit),
  };
  const placed = flow(
    ctx,
    area,
    [
      headingBlock(ctx, heading, 7 * typeScale(ctx)),
      bodyBlock(ctx, body, 4.4 * typeScale(ctx), { gap: unit }),
    ],
    {
      vertical: 'top',
      align: TextAlign.CENTER,
    },
  );
  return {
    pictures: [slot('logo', assetId, logoBox, { fit: PictureFit.CONTAIN })],
    layers: placed.layers,
  };
}
