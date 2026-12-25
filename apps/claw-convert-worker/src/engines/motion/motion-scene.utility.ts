/* oxlint-disable security/detect-non-literal-fs-filename -- the path is built from the job's own scratch directory */
import { writeFile } from 'node:fs/promises';

import { FileErrorCode, FileFormat } from '@claw/shared-types';
import sharp from 'sharp';

import { removeStem, scratchPath } from '../video/utilities/video-files.utility';
import { inspectMedia } from '../video/utilities/video-probe.utility';
import { ffmpegOrRefuse, overLimit, refuse } from '../video/utilities/video-refusal.utility';
import { captionPng, captionReserve } from './motion-caption.utility';
import { ffmpegWithFrames } from './motion-ffmpeg.utility';
import { sceneInputArgs, sceneOutputArgs } from './motion-graph.utility';
import {
  artPng,
  checkedBox,
  composeStack,
  cornerMask,
  glyphPng,
  pictureFile,
} from './motion-layers.utility';
import { isAnimated, sceneFrames, withinDeadline } from './motion-limits.utility';
import {
  ANIMATION_SHARE,
  CLIP_FORMATS,
  ENTER,
  MAX_ART_PIECES,
  MAX_ENTERS,
  PART_STEM,
  PNG_LEVEL,
  RIGHT_TO_LEFT,
  SCENE_STEM,
  SIDE_ENTRY_IDS,
  SIDE_SLIDE_FACTOR,
} from './motion.constants';
import type {
  ArtPiece,
  EnteringLayers,
  EnterItem,
  EntranceLook,
  LayerBox,
  MotionContext,
  MotionScene,
  MovingArt,
  MovingItem,
  PictureSlot,
  SceneClip,
  SceneDrawingView,
  SceneFiles,
  SceneGraphRequest,
  SceneLayer,
  SceneRequest,
  Size,
  StackItem,
} from './motion.types';

function sceneRequest(
  context: MotionContext,
  scene: MotionScene,
  reserve: number,
  progress?: number,
): SceneRequest {
  const { spec, size } = context;
  return {
    style: spec.style,
    language: spec.language,
    shape: spec.shape,
    height: spec.height,
    frame: size,
    bottomReserve: reserve,
    digits: context.digits,
    picture: context.pictures.get(scene.id) ?? null,
    ...(progress === undefined ? {} : { progress }),
  };
}

function stackOf(
  drawing: SceneDrawingView,
  pictures: readonly PictureSlot[],
  withAmbient: boolean,
): StackItem[] {
  return [
    { kind: 'svg', layer: drawing.background },
    ...(withAmbient && drawing.ambient !== null
      ? [{ kind: 'svg', layer: drawing.ambient } satisfies StackItem]
      : []),
    ...pictures.map((slot): StackItem => ({ kind: 'picture', slot })),
  ];
}

/** A still piece of the decoration laid where it belongs on a full frame. */
async function artItem(context: MotionContext, piece: ArtPiece): Promise<StackItem> {
  const { x, y } = checkedBox(piece.box, context.size);
  const data = await sharp({
    create: {
      width: context.size.width,
      height: context.size.height,
      channels: 4,
      background: '#00000000',
    },
  })
    .composite([
      {
        input: await artPng(piece.svg, context.job.limits.maxPixels),
        left: x,
        top: y,
      },
    ])
    .png({ compressionLevel: PNG_LEVEL })
    .toBuffer();
  return { kind: 'png', data };
}

/** The moving decoration saved as pictures of its own size, one per piece. */
async function artFiles(
  context: MotionContext,
  index: number,
  pieces: readonly ArtPiece[],
): Promise<{ art: MovingArt[]; files: string[] }> {
  const art: MovingArt[] = [];
  const files: string[] = [];
  for (const [position, { svg, glyph, ...moving }] of pieces.slice(0, MAX_ART_PIECES).entries()) {
    const png =
      glyph === undefined
        ? await artPng(svg, context.job.limits.maxPixels)
        : await glyphPng(glyph, moving.box, context.job.limits.maxPixels);
    files.push(await savePng(context, index, `art${String(position)}`, png));
    art.push(moving);
  }
  return { art, files };
}

/** The finished pictures of an animated scene, one PNG after the other; only the first seconds move. */
async function animatedFrames(
  context: MotionContext,
  scene: MotionScene,
  frames: number,
  caption: Buffer | null,
  reserve: number,
): Promise<Buffer> {
  const { settings, fps, deps } = context;
  // The count-up or the growth ends early in the scene and the final picture then rests for the rest of it.
  const movingSec = Math.min(settings.maxAnimatedSeconds, (frames / fps) * ANIMATION_SHARE);
  const moving = Math.max(1, Math.min(frames, Math.round(movingSec * fps)));
  const chunks: Buffer[] = [];
  let bytes = 0;
  for (let index = 0; index < moving; index += 1) {
    withinDeadline(context.job, context.deadline);
    const drawing = deps.drawScene(
      scene,
      sceneRequest(context, scene, reserve, moving === 1 ? 1 : index / (moving - 1)),
    );
    if (drawing.pictures.some((slot) => slot.video)) {
      refuse(FileErrorCode.CONVERSION_FAILED, { check: 'animatedClip' });
    }
    const items: StackItem[] = [
      ...stackOf(drawing, drawing.pictures, true),
      ...drawing.layers.map((layer): StackItem => ({ kind: 'svg', layer })),
      ...(caption === null ? [] : [{ kind: 'png', data: caption } satisfies StackItem]),
    ];
    const frame = await composeStack(context, items, 'black');
    bytes += frame.length;
    if (bytes > settings.maxPipeBytes) {
      overLimit('pipeBytes', bytes, settings.maxPipeBytes);
    }
    chunks.push(frame);
  }
  return Buffer.concat(chunks);
}

function isMoving(slot: PictureSlot): boolean {
  return slot.video || (slot.slowZoom && slot.fit === 'cover');
}

async function savePng(
  context: MotionContext,
  index: number,
  name: string,
  data: Buffer,
): Promise<string> {
  const target = scratchPath(
    context.job.scratchDir,
    `${PART_STEM}-${String(index)}-${name}`,
    FileFormat.PNG,
  );
  await writeFile(target, data);
  return target;
}

async function movingFiles(
  context: MotionContext,
  index: number,
  slots: readonly PictureSlot[],
): Promise<{ items: MovingItem[]; files: SceneFiles['items'] }> {
  const items: MovingItem[] = [];
  const files: { path: string; seconds: number; mask: string | null }[] = [];
  for (const [position, slot] of slots.entries()) {
    const box = checkedBox(slot.box, context.size);
    const masked = !slot.video && slot.cornerRadius > 0;
    items.push({ video: slot.video, zoom: slot.slowZoom, fit: slot.fit, box, masked });
    if (slot.video) {
      const asset = context.assets.get(slot.assetId);
      if (asset === undefined || !CLIP_FORMATS.has(asset.format)) {
        return refuse(FileErrorCode.SOURCE_MISSING, { check: 'clip' });
      }
      const facts = await inspectMedia(
        withinDeadline(context.job, context.deadline),
        asset,
        asset.index,
      );
      if (facts === null || facts.width === 0 || facts.durationSec <= 0) {
        return refuse(FileErrorCode.SOURCE_CORRUPT, { check: 'clip' });
      }
      files.push({ path: asset.path, seconds: 0, mask: null });
    } else {
      const picture = await pictureFile(context, slot, box, false);
      files.push({
        path: await savePng(context, index, `item${String(position)}`, picture),
        seconds: 0,
        mask: masked
          ? await savePng(
              context,
              index,
              `mask${String(position)}`,
              await cornerMask(box, slot.cornerRadius),
            )
          : null,
      });
    }
  }
  return { items, files };
}

/** Where the ink of a full-frame layer is, with a little room, on even numbers so the overlay stays on whole chroma samples. */
async function inkBox(full: Buffer, size: Size): Promise<LayerBox | null> {
  try {
    const { info } = await sharp(full).trim({ threshold: 1 }).toBuffer({ resolveWithObject: true });
    const left = -(info.trimOffsetLeft ?? 0);
    const top = -(info.trimOffsetTop ?? 0);
    const x = evenDown(Math.max(0, left - ENTER.edgePad));
    const y = evenDown(Math.max(0, top - ENTER.edgePad));
    return {
      x,
      y,
      width: Math.min(size.width - x, info.width + (left - x) + ENTER.edgePad),
      height: Math.min(size.height - y, info.height + (top - y) + ENTER.edgePad),
    };
  } catch {
    return null;
  }
}

function evenDown(value: number): number {
  return Math.floor(value / 2) * 2;
}

/**
 * Each drawn layer becomes a small picture of its own ink that ffmpeg fades and slides in, one after the other. A
 * wide shape (a panel, a scrim) only fades. Layers beyond what a graph should hold stay in the background.
 */
async function enteringLayers(
  context: MotionContext,
  index: number,
  layers: readonly SceneLayer[],
  look: EntranceLook,
  seconds: number,
  rtl: boolean,
): Promise<EnteringLayers> {
  const { size } = context;
  const crops: { box: LayerBox; png: Buffer; slidePx: number; side: boolean }[] = [];
  for (const layer of layers.slice(0, MAX_ENTERS)) {
    const full = await composeStack(context, [{ kind: 'svg', layer }], 'clear');
    const box = await inkBox(full, size);
    if (box === null) {
      continue;
    }
    const png = await sharp(full)
      .extract({ left: box.x, top: box.y, width: box.width, height: box.height })
      .png({ compressionLevel: PNG_LEVEL })
      .toBuffer();
    const wide = box.width >= size.width * ENTER.fullWidthShare || box.height >= size.height / 2;
    const side = SIDE_ENTRY_IDS.test(layer.id ?? '');
    const slidePx = wide && !side ? 0 : look.slide * Math.min(size.width, size.height);
    crops.push({ box, png, slidePx, side });
  }
  const count = crops.length;
  const room = seconds * ENTER.maxShare - ENTER.delaySec - look.enterSec;
  const stagger =
    count > 1 ? Math.max(ENTER.minStaggerSec, Math.min(look.staggerSec, room / (count - 1))) : 0;
  const items: EnterItem[] = [];
  const files: string[] = [];
  for (const [position, crop] of crops.entries()) {
    const sideways = crop.side && crop.slidePx > 0;
    items.push({
      x: crop.box.x,
      y: crop.box.y,
      delaySec: ENTER.delaySec + position * stagger,
      enterSec: look.enterSec,
      slidePx: sideways ? 0 : crop.slidePx,
      // Rows come in from where their reading starts.
      slideXPx: sideways ? crop.slidePx * SIDE_SLIDE_FACTOR * (rtl ? 1 : -1) : 0,
    });
    files.push(await savePng(context, index, `enter${String(position)}`, crop.png));
  }
  return { items, files, baked: layers.slice(MAX_ENTERS) };
}

async function layeredScene(
  context: MotionContext,
  scene: MotionScene,
  index: number,
  frames: number,
  caption: Buffer | null,
  reserve: number,
  target: string,
): Promise<void> {
  const { deps, spec, size, fps } = context;
  const drawing = deps.drawScene(scene, sceneRequest(context, scene, reserve));
  const moving = drawing.pictures.filter((slot) => isMoving(slot));
  const baked = drawing.pictures.filter((slot) => !isMoving(slot));
  const seconds = frames / fps;
  // The soft light drifts only over a plain background; under a picture that stays put it would slide against it,
  // and with the decoration's own movement it would be a second full-frame blend for nothing.
  const drifts = drawing.ambient !== null && baked.length === 0 && drawing.art.length === 0;
  // What never moves in the decoration is painted into the background once.
  const card = drawing.art.find((piece) => piece.motion === 'still');
  const moves = drawing.art.filter((piece) => piece !== card);
  const entering = await enteringLayers(
    context,
    index,
    drawing.layers,
    deps.entranceLook(spec.style),
    seconds,
    isRightToLeft(scene),
  );
  const base = await composeStack(
    context,
    [
      ...stackOf(drawing, baked, !drifts),
      ...(card === undefined ? [] : [await artItem(context, card)]),
      ...entering.baked.map((layer): StackItem => ({ kind: 'svg', layer })),
    ],
    'black',
  );
  const { items, files } = await movingFiles(context, index, moving);
  const ambient =
    drifts && drawing.ambient !== null
      ? await savePng(
          context,
          index,
          'ambient',
          await composeStack(context, [{ kind: 'svg', layer: drawing.ambient }], 'clear'),
        )
      : null;
  const decoration = await artFiles(context, index, moves);
  const request: SceneGraphRequest = {
    size,
    fps,
    frames,
    move: scene.move,
    source: 'layers',
    art: decoration.art,
    items,
    hasTop: caption !== null,
    variant: index,
    intro: deps.introColour(spec.style),
    rtl: isRightToLeft(scene),
    ambient: ambient !== null,
    enters: entering.items,
    topDelaySec: caption === null ? null : ENTER.captionDelaySec,
  };
  await ffmpegOrRefuse(withinDeadline(context.job, context.deadline), [
    ...sceneInputArgs(request, {
      base: await savePng(context, index, 'base', base),
      ambient,
      enters: entering.files,
      art: decoration.files,
      items: files.map((file) => ({ ...file, seconds })),
      top: caption === null ? null : await savePng(context, index, 'top', caption),
    }),
    ...sceneOutputArgs(request, target),
  ]);
}

function isRightToLeft(scene: MotionScene): boolean {
  return RIGHT_TO_LEFT.test(`${scene.heading ?? ''}${scene.body ?? ''}${scene.say ?? ''}`);
}

/** Draws one scene and writes it as its own small clip; nothing of it stays in memory afterwards. */
export async function renderSceneClip(
  context: MotionContext,
  scene: MotionScene,
  index: number,
): Promise<SceneClip> {
  const { spec, size, fps, job, deps } = context;
  const frames = sceneFrames(scene.seconds, fps);
  const target = scratchPath(job.scratchDir, `${SCENE_STEM}-${String(index)}`, FileFormat.MP4);
  const showCaption = spec.captions && scene.say !== undefined && scene.say !== '';
  const look = deps.captionLook(spec.style);
  const said = deps.localise(scene.say ?? '', context.digits);
  const caption = showCaption ? await captionPng(said, size, look) : null;
  const reserve = showCaption ? captionReserve(said, size, look) : 0;
  if (isAnimated(scene)) {
    // The count-up is drawn frame by frame; the decoration over it keeps moving while the figure rests.
    const decoration = await artFiles(
      context,
      index,
      deps.drawScene(scene, sceneRequest(context, scene, reserve)).art,
    );
    const request: SceneGraphRequest = {
      size,
      fps,
      frames,
      move: scene.move,
      source: 'frames',
      art: decoration.art,
      items: [],
      hasTop: false,
      variant: index,
      intro: deps.introColour(spec.style),
      rtl: isRightToLeft(scene),
    };
    await ffmpegWithFrames(
      withinDeadline(job, context.deadline),
      [
        ...sceneInputArgs(request, {
          base: null,
          art: decoration.files,
          items: [],
          top: null,
        }),
        ...sceneOutputArgs(request, target),
      ],
      await animatedFrames(context, scene, frames, caption, reserve),
    );
  } else {
    await layeredScene(context, scene, index, frames, caption, reserve, target);
  }
  await removeStem(job.scratchDir, `${PART_STEM}-${String(index)}`);
  return { path: target, frames };
}
