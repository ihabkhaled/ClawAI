import { z } from 'zod';

import {
  ACTOR_ID_PATTERN,
  ACTOR_MAX_CHARGE_USD_CEILING,
  VENDOR_ITEM_PATH_MAX_CHARS,
  VENDOR_ITEMS_HARD_MAX,
} from '../constants/vendor-read.constants';
import { isSafeUrlPrefix } from '../utilities/url-prefix.utility';
import { PlatformReadKind, VendorPlatform } from '../enums/platform-read-kind.enum';

const RESERVED_NAMES: ReadonlySet<string> = new Set(['__proto__', 'prototype', 'constructor']);
const SEGMENT = /^[A-Za-z0-9_-]{1,64}$/u;

function isPlainPath(path: string): boolean {
  return path.split('.').every((segment) => SEGMENT.test(segment) && !RESERVED_NAMES.has(segment));
}

/** A dotted property path such as `data.items`. It only names properties; it is never evaluated. */
const fieldPath = z
  .string()
  .min(1)
  .max(VENDOR_ITEM_PATH_MAX_CHARS)
  .refine(
    (path) => isPlainPath(path) && path.split('.').length <= 8,
    'a plain dotted property path',
  );

/** An empty path means the reply itself. */
const itemsPath = z
  .string()
  .max(VENDOR_ITEM_PATH_MAX_CHARS)
  .refine((path) => path === '' || isPlainPath(path), 'a plain dotted property path');

/** The fields read from one item of a vendor reply. Each is a path into the item. */
export const vendorFieldsSchema = z.strictObject({
  title: fieldPath.optional(),
  url: fieldPath.optional(),
  /** The CONTRACTS name for a short text; `text` is the long form (a transcript, a post body). Either may be named. */
  snippet: fieldPath.optional(),
  text: fieldPath.optional(),
  author: fieldPath.optional(),
  publishedAt: fieldPath.optional(),
  /** A fixed https address put in front of a link the vendor gives as a path only (`/r/x/comments/...`). */
  urlPrefix: z
    .string()
    .refine(isSafeUrlPrefix, 'an https address with at most a short plain path')
    .optional(),
});

export type VendorFields = z.infer<typeof vendorFieldsSchema>;

/** `publicConfig.actor` of an ACTOR_RUN row (CONTRACTS section 7; `author` and an optional `title` are additions). */
export const actorConfigSchema = z.strictObject({
  actorId: z.string().regex(ACTOR_ID_PATTERN),
  /** The input the actor is started with. `{{query}}` and `{{limit}}` are the only placeholders; checked apart. */
  input: z.record(z.string().max(64), z.unknown()),
  itemsPath: itemsPath.optional(),
  fields: vendorFieldsSchema.refine((fields) => fields.url !== undefined, {
    message: 'url is required',
  }),
  maxItems: z.number().int().min(1).max(VENDOR_ITEMS_HARD_MAX),
  maxChargeUsd: z.number().positive().max(ACTOR_MAX_CHARGE_USD_CEILING),
});

export type ActorConfig = z.infer<typeof actorConfigSchema>;

/**
 * `publicConfig.read` of a vendor row: which platform and which public thing it reads. For a mapped HTTP row it
 * also says how to read the reply (`itemsPath`, `fields`), because the search mapping cannot carry a long text or an
 * author.
 */
export const platformReadConfigSchema = z.strictObject({
  platform: z.enum(VendorPlatform),
  what: z.enum(PlatformReadKind),
  itemsPath: itemsPath.optional(),
  fields: vendorFieldsSchema.optional(),
  maxItems: z.number().int().min(1).max(VENDOR_ITEMS_HARD_MAX).optional(),
});

export type PlatformReadConfig = z.infer<typeof platformReadConfigSchema>;
