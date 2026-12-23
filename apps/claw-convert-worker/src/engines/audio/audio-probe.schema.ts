import { z } from 'zod';

const tags = z.record(z.string(), z.unknown()).default({});

export const audioProbeSchema = z.object({
  streams: z
    .array(
      z.object({
        codec_type: z.string().optional(),
        codec_name: z.string().optional(),
        codec_tag_string: z.string().optional(),
        sample_rate: z.coerce.number().optional(),
        channels: z.number().optional(),
        bits_per_sample: z.number().optional(),
        bits_per_raw_sample: z.coerce.number().optional(),
        tags,
      }),
    )
    .default([]),
  format: z.object({
    format_name: z.string().default(''),
    duration: z.coerce.number().optional(),
    tags,
  }),
});
