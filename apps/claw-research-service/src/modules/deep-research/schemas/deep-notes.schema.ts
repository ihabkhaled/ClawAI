import { z } from 'zod';

/** One note per page number; the note text is cleaned and capped by code afterwards. */
export const notesReplySchema = z.object({ notes: z.array(z.unknown()).max(200) });

export const noteEntrySchema = z.object({
  page: z.number().int().min(1).max(1000),
  note: z.string().max(10_000),
});
