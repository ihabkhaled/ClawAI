import { z } from 'zod';

import { HIGHLIGHT_PROBE_RAW_TITLE_MAX_CHARS } from '../constants/highlight-source.constants';

const optionalNumber = z.number().finite().nullable().optional().catch(null);
const optionalText = z.string().max(64).nullable().optional().catch(null);

/** The fields the probe prints. Every one is untrusted: a wrong type reads as absent. */
export const highlightYtdlpProbeSchema = z.object({
  id: z
    .union([z.string().max(512), z.number()])
    .nullable()
    .optional()
    .catch(null),
  title: z.string().max(HIGHLIGHT_PROBE_RAW_TITLE_MAX_CHARS).nullable().optional().catch(null),
  duration: optionalNumber,
  live_status: optionalText,
  is_live: z.boolean().nullable().optional().catch(null),
  extractor_key: optionalText,
  width: optionalNumber,
  height: optionalNumber,
  vcodec: optionalText,
  ext: optionalText,
  filesize: optionalNumber,
  filesize_approx: optionalNumber,
  tbr: optionalNumber,
  _type: optionalText,
});
