import { FileEngineId, FileFormat, FileOpType } from '@claw/shared-types';
import { z } from 'zod';

import { convertWorkerSettings } from '../settings/convert-worker.settings';
import {
  MAX_INPUT_NAME_LENGTH,
  MAX_KEY_LENGTH,
  MAX_OP_LIST_ITEMS,
  MAX_OP_TEXT_LENGTH,
  MAX_OPS,
  MAX_SENT_SETTINGS,
} from './protocol.constants';

const { settings } = convertWorkerSettings;
const positive = z.number().int().positive();
const scalar = z.union([z.number(), z.boolean(), z.string().max(MAX_OP_TEXT_LENGTH)]);
const range = z.strictObject({ from: positive, to: positive });
const opValue = z.union([scalar, z.array(z.union([z.number(), range])).max(MAX_OP_LIST_ITEMS)]);

/** A shape and size bound, not the meaning of each op: every engine range-checks what it uses. */
const opSchema = z.object({ type: z.enum(FileOpType) }).catchall(opValue);

export const jobHeaderSchema = z.strictObject({
  engine: z.enum(FileEngineId),
  outputFormat: z.enum(FileFormat),
  ops: z.array(opSchema).max(MAX_OPS),
  inputs: z
    .array(
      z.strictObject({
        format: z.enum(FileFormat),
        bytes: positive,
        /** The user's own name: a label only. */
        name: z.string().min(1).max(MAX_INPUT_NAME_LENGTH).optional(),
      }),
    )
    .min(1)
    .max(settings.maxInputFiles.max),
  limits: z.strictObject({
    timeoutMs: positive,
    maxInputBytes: positive,
    maxOutputBytes: positive,
    maxOutputFiles: positive,
    maxMemoryBytes: positive,
    maxPages: positive,
    maxPixels: positive,
    maxEntries: positive,
    maxDurationSec: positive,
    maxVideoHeight: positive,
  }),
  queue: z.strictObject({
    concurrency: positive.max(settings.concurrency.max),
    queueMaxDepth: z.number().int().min(0).max(settings.queueMaxDepth.max),
    queueWaitMs: positive.max(settings.queueWaitMs.max),
  }),
  /** What an admin set for this engine, by full setting key. */
  settings: z
    .record(z.string().max(MAX_KEY_LENGTH), z.union([z.number(), z.boolean()]))
    .refine((value) => Object.keys(value).length <= MAX_SENT_SETTINGS)
    .optional(),
  /** passwordRef to password. Never logged, stored or put in a command line. */
  secrets: z
    .record(z.string().max(MAX_KEY_LENGTH), z.string().max(MAX_OP_TEXT_LENGTH))
    .refine((value) => Object.keys(value).length <= MAX_OPS)
    .optional(),
  /** Language of text an engine writes itself. */
  locale: z
    .string()
    .regex(/^[A-Za-z0-9-]{2,35}$/u)
    .optional(),
});
