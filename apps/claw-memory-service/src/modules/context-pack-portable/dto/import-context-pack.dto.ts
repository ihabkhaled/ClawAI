import { z } from 'zod';
import { addContextPackItemSchema } from '../../context-packs/dto/add-context-pack-item.dto';
import { createContextPackSchema } from '../../context-packs/dto/create-context-pack.dto';
import { CONTEXT_PACK_IMPORT_MAX_ITEMS } from '../constants/context-pack-portable.constants';

/**
 * An item of an exported pack. The field rules are the add-item DTO's own; the export
 * writes `null` for an empty content or url, so those two also accept `null`. The rest
 * of the export row (file and memory references, enabled flag, token estimate) is dropped.
 */
export const importContextPackItemSchema = z.object({
  itemType: addContextPackItemSchema.shape.itemType,
  content: addContextPackItemSchema.shape.content.nullable(),
  url: addContextPackItemSchema.shape.url.nullable(),
  sortOrder: addContextPackItemSchema.shape.sortOrder,
  pinned: addContextPackItemSchema.shape.pinned,
});

/** The pack's own fields follow the create-pack DTO; scope and visibility are not imported. */
export const importContextPackSchema = z.object({
  name: createContextPackSchema.shape.name,
  description: createContextPackSchema.shape.description.nullable(),
  tags: createContextPackSchema.shape.tags,
  items: z.array(importContextPackItemSchema).max(CONTEXT_PACK_IMPORT_MAX_ITEMS),
});

export type ImportContextPackDto = z.infer<typeof importContextPackSchema>;
