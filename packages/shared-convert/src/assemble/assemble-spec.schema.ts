import { z } from 'zod';

import {
  ASSEMBLE_FPS,
  ASSEMBLE_HEIGHTS,
  ASSEMBLE_MAX_TRIM_MS,
  ASSEMBLE_SHAPES,
  ASSET_ID_PATTERN,
} from './assemble.constants';
import { assembleSettings } from '../settings/assemble.settings';

const { settings } = assembleSettings;
const MAX_MS = settings.maxOutputSeconds.max * 1000;

const assetId = z.string().regex(ASSET_ID_PATTERN);

const clipSchema = z.strictObject({
  assetId,
  trimStartMs: z.number().int().min(0).max(ASSEMBLE_MAX_TRIM_MS).optional(),
  seconds: z.number().positive().max(settings.maxOutputSeconds.max).optional(),
  keepSound: z.boolean(),
});

const captionSchema = z.strictObject({
  startMs: z.number().int().min(0).max(MAX_MS),
  endMs: z.number().int().min(1).max(MAX_MS),
  text: z.string().min(1).max(settings.maxCaptionChars.max),
});

/**
 * The job of the assemble engine, sent as its first input (a JSON file). Shape and numbers are held
 * to the largest value an admin could ever set; the engine holds them to the values that are set.
 */
export const assembleSpecSchema = z.strictObject({
  shape: z.enum(ASSEMBLE_SHAPES),
  height: z.literal(ASSEMBLE_HEIGHTS),
  fps: z.literal(ASSEMBLE_FPS),
  clips: z.array(clipSchema).min(1).max(settings.maxClips.max),
  voiceAssetId: assetId.optional(),
  musicAssetId: assetId.optional(),
  captions: z.array(captionSchema).max(settings.maxCaptions.max),
  fadeMs: z.number().int().min(0).max(settings.maxFadeMs.max),
});
