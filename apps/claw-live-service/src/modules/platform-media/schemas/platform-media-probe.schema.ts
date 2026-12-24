import { z } from 'zod';

/** What ffprobe answers about a file this module reads or made. */
export const platformMediaProbeSchema = z.object({
  format: z.object({ duration: z.coerce.number().positive() }),
  streams: z.array(
    z.object({
      codec_type: z.string(),
      disposition: z.object({ attached_pic: z.number() }).partial().optional(),
    }),
  ),
});
