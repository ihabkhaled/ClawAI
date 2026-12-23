import { z } from 'zod';
import { LinkFileFormat } from '@claw/shared-types';

import { fileSlotSchema } from './file-slot.dto';

// invariant(security): no resize may ask for more pixels per side than this.
const MAX_RESIZE_SIDE = 10_000;
const side = z.number().int().positive().max(MAX_RESIZE_SIDE).optional();

// invariant(wire): the longest link and id this route parses. A link over LINK_MAX_URL_CHARS is
// parsed here so it can be refused with that reason rather than a bare 400.
const MAX_URL_CHARS = 100_000;
const MAX_ID_CHARS = 64;

export const deliverFileSchema = z
  .object({
    userId: z.string().min(1).max(MAX_ID_CHARS),
    format: z.nativeEnum(LinkFileFormat),
    url: z.string().url().max(MAX_URL_CHARS).optional(),
    fileId: z.string().min(1).max(MAX_ID_CHARS).optional(),
    /** The daily slot of this file (`fileReservationKey`). Null: an input of a later counted step. */
    reservation: fileSlotSchema.nullable().optional(),
    resize: z.object({ smaller: z.boolean().optional(), width: side, height: side }).optional(),
  })
  .refine((body) => (body.url === undefined) !== (body.fileId === undefined), {
    message: 'Give exactly one of url and fileId',
  });

export type DeliverFileDto = z.infer<typeof deliverFileSchema>;
