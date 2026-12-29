import { z } from 'zod';
import {
  REQUEST_HELPER_GOAL_MAX_CHARS,
  REQUEST_HELPER_LANGUAGE_MAX_CHARS,
  REQUEST_HELPER_QUESTION_MAX_CHARS,
} from '../constants/runtime-v2-request-helper.constants';

export const requestHelperBriefSchema = z.object({
  language: z.string().trim().min(1).max(REQUEST_HELPER_LANGUAGE_MAX_CHARS),
  goal: z.string().trim().min(1).max(REQUEST_HELPER_GOAL_MAX_CHARS),
  deliverables: z.array(z.enum(['code', 'file', 'image', 'video', 'answer'])).max(5),
  needsWeb: z.boolean(),
  needsFiles: z.boolean(),
  openQuestion: z.string().trim().max(REQUEST_HELPER_QUESTION_MAX_CHARS).nullable(),
});

export type RequestHelperBrief = z.infer<typeof requestHelperBriefSchema>;
