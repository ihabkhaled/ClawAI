import { FileErrorCode, FileFormat, type FileJob, type FileJobResult } from '@claw/shared-types';

import { CONTAINER_OUTPUTS, JOIN_FPS } from '../video/constants/video.constants';
import { scratchPath } from '../video/utilities/video-files.utility';
import { assertWhole, inspectMedia, readPackets } from '../video/utilities/video-probe.utility';
import { overLimit, refuse } from '../video/utilities/video-refusal.utility';
import { PICTURE_TYPES, SOUND_FORMATS } from './slideshow.constants';
import type {
  SlideshowContext,
  SlideshowInput,
  SlideshowInputs,
  SlideshowSettingValues,
  Sound,
} from './slideshow.types';
import { preparePictures } from './slideshow-pictures.utility';
import { holdFrames, pictureOrder, toSlideshowPlan, videoLength } from './slideshow-plan.utility';
import { renderSlideshow } from './slideshow-render.utility';

async function openSound(context: SlideshowContext, input: SlideshowInput): Promise<Sound> {
  const media = await inspectMedia(context.job, input, input.index);
  if (media === null) {
    return refuse(FileErrorCode.SOURCE_CORRUPT);
  }
  if (media.audioCodec === null) {
    return refuse(FileErrorCode.NO_AUDIO_TRACK);
  }
  const packets = await readPackets(context.job, input, media);
  // An MP3 has no index: the stated length is a guess, the packets are the truth.
  if (input.format !== FileFormat.MP3) {
    assertWhole(media, packets);
  }
  const soundSec = packets.endSec;
  if (soundSec <= 0) {
    return refuse(FileErrorCode.SOURCE_CORRUPT);
  }
  const startSec = context.plan.trim?.startSec ?? 0;
  if (startSec >= soundSec) {
    overLimit('startSec', startSec, soundSec);
  }
  const endSec = Math.min(context.plan.trim?.endSec ?? soundSec, soundSec);
  if (endSec <= startSec) {
    refuse(FileErrorCode.CONVERSION_FAILED, { check: 'range' });
  }
  return { path: input.path, format: input.format, startSec, lengthSec: endSec - startSec };
}

function assertRange(context: SlideshowContext, hasSound: boolean): void {
  const { startSec, endSec } = context.plan.trim ?? {};
  // Without sound there is nothing to start later in.
  if (endSec === 0 || (!hasSound && (startSec ?? 0) > 0)) {
    refuse(FileErrorCode.CONVERSION_FAILED, { check: 'range' });
  }
}

/** Refuses what the request or a switch rules out, before any file is opened. */
function sortInputs(context: SlideshowContext): SlideshowInputs {
  const { job, settings } = context;
  const inputs = job.inputs.map((input, index) => ({ ...input, index }));
  const pictures = inputs.filter((input) => PICTURE_TYPES.has(input.format));
  const sounds = inputs.filter((input) => SOUND_FORMATS.has(input.format));
  const known = pictures.length + sounds.length === inputs.length;
  if (!known || sounds.length > 1 || !CONTAINER_OUTPUTS.has(job.outputFormat)) {
    refuse(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  if (pictures.length === 0) {
    refuse(FileErrorCode.SOURCE_MISSING);
  }
  if (!settings.slideshowEnabled || (sounds.length > 0 && !settings.audioEnabled)) {
    refuse(FileErrorCode.ENGINE_UNAVAILABLE, { check: 'switchedOff' });
  }
  if (pictures.length > settings.maxImages) {
    overLimit('pictures', pictures.length, settings.maxImages);
  }
  assertRange(context, sounds.length > 0);
  return { pictures, sound: sounds[0] };
}

export async function runSlideshowJob(
  job: FileJob,
  settings: SlideshowSettingValues,
): Promise<FileJobResult> {
  const context: SlideshowContext = { job, settings, plan: toSlideshowPlan(job.ops) };
  const sorted = sortInputs(context);
  const ordered = pictureOrder(sorted.pictures, context.plan.merge?.order);
  const sound = sorted.sound ? await openSound(context, sorted.sound) : null;
  const lengthSec = videoLength(context, ordered.length, sound?.lengthSec ?? null);
  const { frames, lossNotes } = await preparePictures(context, ordered);
  const output = await renderSlideshow(context, {
    frames,
    holds: holdFrames(frames.length, lengthSec, JOIN_FPS),
    sound,
    lengthSec,
    target: scratchPath(job.scratchDir, 'slideshow', job.outputFormat),
  });
  return { ok: true, outputs: [output], lossNotes };
}
