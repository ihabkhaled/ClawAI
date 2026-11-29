import { z } from 'zod';

import { HIGHLIGHT_SOURCE_URL_MAX_CHARS } from '../../contracts/constants/highlight-limits.constants';

export const highlightProbeBodySchema = z.strictObject({
  url: z.string().min(1).max(HIGHLIGHT_SOURCE_URL_MAX_CHARS),
});
