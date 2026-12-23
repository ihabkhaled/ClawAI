import {
  FileAction,
  FileDestination,
  FileInputFamily,
  type FileIntent,
  FileMissing,
  type FileOp,
  FileOpType,
  FileRefusal,
  type FileSourceHandle,
} from '@claw/shared-types';
import { z } from 'zod';

// invariant(security): shape bounds of routing's answer; what an operation may ask is checked again by file-service.
const MAX_ITEMS = 60;
// invariant(security): longest text field of routing's answer that is read at all.
const MAX_TEXT = 1_000;
const text = z.string().max(MAX_TEXT);

const isHandle = (value: string): value is FileSourceHandle =>
  value === 'PASTE' || value === 'THREAD' || /^(?:ATT|LINK|FILE)\d{1,3}$/u.test(value);

/** `turnIntent.file` as routing sends it. */
export const fileIntentSchema: z.ZodType<FileIntent, unknown> = z.object({
  action: z.enum(FileAction),
  sources: z.array(z.string().refine(isHandle)).max(MAX_ITEMS) as z.ZodType<FileSourceHandle[]>,
  outputFormats: z.array(z.string().min(1).max(16)).max(MAX_ITEMS),
  ops: z.array(z.looseObject({ type: z.enum(FileOpType) })).max(MAX_ITEMS) as unknown as z.ZodType<
    FileOp[]
  >,
  changesWords: z.literal(true).optional(),
  mayChangeWords: z.literal(true).optional(),
  ambiguity: z
    .object({ missing: z.enum(FileMissing), choices: z.array(text).max(MAX_ITEMS) })
    .nullable(),
  refusal: z.enum(FileRefusal).nullable(),
  library: z
    .object({
      name: text.optional(),
      kind: z.enum(FileInputFamily).optional(),
      createdAfter: text.optional(),
      createdBefore: text.optional(),
    })
    .optional(),
  destination: z.enum(FileDestination).optional(),
  language: z.string().max(40),
  reply: text.optional(),
  confidence: z.number().min(0).max(1),
}) as unknown as z.ZodType<FileIntent, unknown>;
