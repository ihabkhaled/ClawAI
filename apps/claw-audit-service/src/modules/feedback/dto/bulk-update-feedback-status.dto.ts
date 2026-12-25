import { z } from 'zod';
import { FEEDBACK_MAX_PAGE_SIZE } from '@claw/shared-constants';
import { MONGO_OBJECT_ID_PATTERN } from '../constants/feedback-sanitizer.constants';
import { updateFeedbackStatusSchema } from './update-feedback-status.dto';

// A selection is made on one page, so one request never needs more ids than a page holds.
export const bulkUpdateFeedbackStatusSchema = updateFeedbackStatusSchema.extend({
  ids: z.array(z.string().regex(MONGO_OBJECT_ID_PATTERN)).min(1).max(FEEDBACK_MAX_PAGE_SIZE),
});

export type BulkUpdateFeedbackStatusDto = z.infer<typeof bulkUpdateFeedbackStatusSchema>;
