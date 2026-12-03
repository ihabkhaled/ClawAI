import { z } from 'zod';
import { MemoryType } from '../../../generated/prisma';
import { createMemorySchema } from '../../memory/dto/create-memory.dto';
import {
  MEMORY_IMPORT_NDJSON_MAX_CHARS,
  MEMORY_IMPORT_TYPE_MAX_CHARS,
} from '../constants/memory-portable.constants';

export const importMemoriesSchema = z.object({
  ndjson: z.string().max(MEMORY_IMPORT_NDJSON_MAX_CHARS),
});

export type ImportMemoriesDto = z.infer<typeof importMemoriesSchema>;

/**
 * One NDJSON row. Only these five fields are imported; the rest of an exported row
 * (scope, sensitivity, priority, ...) is dropped, so a file can never choose the
 * sensitivity, scope, source or expiry of what it creates. The field rules are the
 * create-memory DTO's own. The type is matched case-insensitively, as before.
 */
export const importMemoryRowSchema = z.object({
  type: z
    .string()
    .max(MEMORY_IMPORT_TYPE_MAX_CHARS)
    .transform((value) => value.toUpperCase())
    .pipe(
      z.enum([MemoryType.FACT, MemoryType.PREFERENCE, MemoryType.INSTRUCTION, MemoryType.SUMMARY]),
    ),
  content: createMemorySchema.shape.content,
  tags: createMemorySchema.shape.tags,
  // An exported row writes `null` for an empty category.
  category: createMemorySchema.shape.category.nullable().transform((value) => value ?? undefined),
  pinned: createMemorySchema.shape.pinned,
});

export type ImportMemoryRowDto = z.infer<typeof importMemoryRowSchema>;
