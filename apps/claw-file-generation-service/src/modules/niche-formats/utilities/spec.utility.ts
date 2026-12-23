import type { z } from 'zod';

import { NicheReason } from '../enums/niche.enums';
import { NicheError } from '../errors/niche.error';
import type { NicheSettingValues, ZipBounds } from '../types/niche.types';

export function zipBounds(values: NicheSettingValues): ZipBounds {
  return { maxEntries: values.maxArchiveEntries, maxUnpackedBytes: values.maxUnpackedBytes };
}

export function parseSpec<Schema extends z.ZodType>(
  schema: Schema,
  source: string,
): z.infer<Schema> {
  let raw: unknown;
  try {
    raw = JSON.parse(source);
  } catch {
    throw NicheError.failed(NicheReason.INVALID_SPEC);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw NicheError.failed(NicheReason.INVALID_SPEC);
  }
  return parsed.data;
}
