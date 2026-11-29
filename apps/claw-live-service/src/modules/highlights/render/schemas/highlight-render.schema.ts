import { HighlightRenditionAspect } from '@claw/shared-types';
import { z } from 'zod';

import { HIGHLIGHT_PATH_ID_PATTERN } from '../../contracts/constants/highlight-storage.constants';
import { HighlightRenderLayout } from '../enums/highlight-render-layout.enum';
import { HighlightRenderResultKind } from '../enums/highlight-render-result-kind.enum';
import { highlightCaptionDocumentSchema } from './highlight-caption.schema';

const pathId = z.string().regex(HIGHLIGHT_PATH_ID_PATTERN);

/** `highlight_work_units.input` of a RENDER unit. */
export const highlightRenderUnitInputSchema = z.strictObject({
  clipId: pathId,
  aspect: z.enum(HighlightRenditionAspect),
});

export const highlightStoredRenderFileSchema = z.strictObject({
  relativePath: z.string().min(1).max(512),
  bytes: z.number().int().min(0),
  sha256: z.string().regex(/^[\da-f]{64}$/u),
});

/** What the unit hands to `persist`, and what `highlight_work_units.result` keeps. */
export const highlightRenderResultSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal(HighlightRenderResultKind.SKIPPED),
    clipId: pathId,
  }),
  z.strictObject({
    kind: z.literal(HighlightRenderResultKind.RENDERED),
    clipId: pathId,
    renditionId: pathId,
    videoFile: highlightStoredRenderFileSchema,
    thumbnailFile: highlightStoredRenderFileSchema.nullable(),
    captionsFile: highlightStoredRenderFileSchema.nullable(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    durationMs: z.number().int().positive(),
    layout: z.enum(HighlightRenderLayout),
    fps: z.number().int().positive(),
    loudnessNormalized: z.boolean(),
    captions: highlightCaptionDocumentSchema,
  }),
]);
