import { z } from 'zod';

const measured = z.string().max(24);

/** The fields of loudnorm's first-pass JSON the second pass needs. */
export const highlightLoudnessReportSchema = z.object({
  input_i: measured,
  input_tp: measured,
  input_lra: measured,
  input_thresh: measured,
  target_offset: measured,
});
