import { jobHeaderSchema } from '@claw/shared-convert';
import {
  FileAction,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  FileLossNote,
} from '@claw/shared-types';
import { z } from 'zod';

import {
  INLINE_TEXT_FORMATS,
  MAX_REQUEST_FORMATS,
  MAX_REQUEST_ID_CHARS,
  MAX_REQUEST_NAME_CHARS,
  MAX_REQUEST_SOURCES,
  MAX_REQUEST_TEXT_CHARS,
  MAX_REQUEST_TEXTS,
} from '../constants/file-transform.constants';

const id = z.string().min(1).max(MAX_REQUEST_ID_CHARS);
const name = z.string().min(1).max(MAX_REQUEST_NAME_CHARS);
const counter = z.number().int().min(0);
const { locale, ops, secrets } = jobHeaderSchema.shape;

/** One file operation chat planned. Shapes only: rights, sizes, formats and limits are judged after. */
export const fileTransformSchema = z
  .strictObject({
    userId: id,
    /** Output format N takes slot `operationIndex + N`: leave that many free before the next operation. */
    reservation: z.strictObject({
      userMessageId: id,
      operationIndex: counter,
      regenerateCounter: counter,
      /** The slot the caller took before (for one output format): it is settled here, none is taken. Null: not counted. */
      holdId: id.nullable().optional(),
    }),
    action: z.enum([FileAction.CREATE, FileAction.CONVERT, FileAction.EDIT, FileAction.ARCHIVE]),
    /** Asks one engine by name: `ocr` for a scan, `image` for a QR code. */
    engine: z.enum(FileEngineId).optional(),
    sources: z
      .array(z.strictObject({ fileId: id }))
      .max(MAX_REQUEST_SOURCES)
      .default([]),
    /** Inputs that are not stored files: pasted text, or an edit plan. They follow the sources. */
    texts: z
      .array(
        z.strictObject({
          format: z.enum(INLINE_TEXT_FORMATS),
          content: z.string().min(1).max(MAX_REQUEST_TEXT_CHARS),
          name: name.optional(),
        }),
      )
      .max(MAX_REQUEST_TEXTS)
      .default([]),
    outputFormats: z.array(z.enum(FileFormat)).min(1).max(MAX_REQUEST_FORMATS),
    ops: ops.default([]),
    /** What the user asked the file to be called, with or without an extension. */
    outputName: name.optional(),
    locale,
    secrets,
  })
  .refine((request) => request.sources.length + request.texts.length > 0, {
    message: 'At least one source or text is required',
  })
  .refine(({ outputFormats, reservation }) => !reservation.holdId || outputFormats.length === 1, {
    message: 'One held slot is one output format',
  });

export type FileTransformDto = z.infer<typeof fileTransformSchema>;

/** Names one finished format by its slot, in a query string. */
export const finishedTransformSchema = z.strictObject({
  userId: id,
  userMessageId: id,
  operationIndex: z.coerce.number().int().min(0),
  regenerateCounter: z.coerce.number().int().min(0),
});

export type FinishedTransformDto = z.infer<typeof finishedTransformSchema>;

const errorParams = z.record(z.string(), z.union([z.string(), z.number()]));

const transformMissSchema = z.strictObject({
  /** The input or output that is not in the result, as the user knows it. */
  name: z.string(),
  errorCode: z.enum(FileErrorCode),
  errorParams: errorParams.optional(),
});

/** One finished answer; also the shape kept for a repeated delivery. */
export const transformDoneSchema = z.strictObject({
  ok: z.literal(true),
  format: z.enum(FileFormat),
  outputs: z
    .array(
      z.strictObject({
        fileId: z.string(),
        filename: z.string(),
        mimeType: z.string(),
        sizeBytes: z.number(),
        format: z.enum(FileFormat),
      }),
    )
    .min(1),
  /** What the conversion dropped. Always said to the user. */
  lossNotes: z.array(z.enum(FileLossNote)).readonly(),
  /** A batch that is not whole says what is missing. */
  missed: z.array(transformMissSchema),
  info: z
    .strictObject({
      ocr: z
        .strictObject({
          confidence: z.number().nullable(),
          languages: z.array(z.string()).readonly(),
          recognisedPages: z.number(),
          textLayerPages: z.number(),
          lowConfidencePages: z.array(z.number()).readonly(),
          emptyPages: z.array(z.number()).readonly(),
          numbersToCheck: z
            .strictObject({ count: z.number(), places: z.array(z.string()).readonly() })
            .optional(),
        })
        .optional(),
      notes: z.array(z.string()).readonly().optional(),
    })
    .optional(),
});

export type TransformDone = z.infer<typeof transformDoneSchema>;
export type TransformMiss = z.infer<typeof transformMissSchema>;
