import { z } from 'zod';

import { HIGHLIGHT_MAX_STREAMS } from '../constants/highlight-ffmpeg.constants';

const shortText = z.string().max(256).optional().catch(undefined);

const streamSchema = z.object({
  codec_type: shortText,
  codec_name: shortText,
  width: z.number().int().min(0).optional().catch(undefined),
  height: z.number().int().min(0).optional().catch(undefined),
  avg_frame_rate: shortText,
  duration: shortText,
  tags: z.object({ DURATION: shortText }).optional().catch(undefined),
  disposition: z.object({ attached_pic: z.number().optional() }).optional().catch(undefined),
  side_data_list: z
    .array(z.object({ rotation: z.number().optional().catch(undefined) }))
    .max(32)
    .optional()
    .catch(undefined),
});

/** `ffprobe -of json` of a local file. The values come from untrusted media. */
export const highlightFfprobeSchema = z.object({
  streams: z.array(streamSchema).max(HIGHLIGHT_MAX_STREAMS),
  format: z.object({ duration: shortText, format_name: shortText }),
});
