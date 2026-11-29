import { z } from 'zod';

import { HIGHLIGHT_PATH_ID_PATTERN } from '../../contracts/constants/highlight-storage.constants';

/** A job id in a route parameter (cuid alphabet, bounded). */
export const highlightStreamJobIdSchema = z.string().regex(HIGHLIGHT_PATH_ID_PATTERN);
