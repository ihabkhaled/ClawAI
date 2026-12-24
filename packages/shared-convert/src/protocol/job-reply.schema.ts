import { FileErrorCode, FileFormat, FileLossNote } from '@claw/shared-types';
import { z } from 'zod';

import {
  MAX_INPUT_NAME_LENGTH,
  MAX_KEY_LENGTH,
  MAX_OP_TEXT_LENGTH,
  MAX_REPLY_ITEMS,
} from './protocol.constants';

const count = z.number().int().min(0);
const percent = z.number().min(0).max(100);
const list = <T extends z.ZodType>(item: T): z.ZodReadonly<z.ZodArray<T>> =>
  z.array(item).max(MAX_REPLY_ITEMS).readonly();
const errorParams = z.record(
  z.string().max(MAX_KEY_LENGTH),
  z.union([z.string().max(MAX_OP_TEXT_LENGTH), z.number()]),
);

const ocrReport = z.strictObject({
  confidence: percent.nullable(),
  languages: list(z.string().max(MAX_KEY_LENGTH)),
  recognisedPages: count,
  textLayerPages: count,
  lowConfidencePages: list(count),
  emptyPages: list(count),
  numbersToCheck: z
    .strictObject({ count, places: list(z.string().max(MAX_KEY_LENGTH)) })
    .optional(),
});

const done = z.strictObject({
  ok: z.literal(true),
  outputs: z
    .array(
      z.strictObject({
        format: z.enum(FileFormat),
        bytes: z.number().int().positive(),
        suggestedName: z.string().max(MAX_INPUT_NAME_LENGTH).optional(),
        sources: list(count).optional(),
      }),
    )
    .min(1)
    .max(MAX_REPLY_ITEMS)
    .readonly(),
  lossNotes: list(z.enum(FileLossNote)).optional(),
  missed: list(
    z.strictObject({
      inputIndex: count,
      errorCode: z.enum(FileErrorCode),
      errorParams: errorParams.optional(),
    }),
  ).optional(),
  info: z
    .strictObject({
      ocr: ocrReport.optional(),
      notes: list(z.string().max(MAX_KEY_LENGTH)).optional(),
    })
    .optional(),
});

const refused = z.strictObject({
  ok: z.literal(false),
  errorCode: z.enum(FileErrorCode),
  errorParams: errorParams.optional(),
  /** The worker never took the job: no place was free (its server says so, never an engine), or it was not there. */
  turnedAway: z.literal(true).optional(),
});

/**
 * The caller checks the worker's answer too: the process that decodes hostile files is the one most
 * likely to be taken over, and its answer names the files the caller writes.
 */
export const jobReplySchema = z.discriminatedUnion('ok', [done, refused]);
