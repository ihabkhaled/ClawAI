import type { z } from 'zod';

import type { jobHeaderSchema } from './job-header.schema';
import type { jobReplySchema } from './job-reply.schema';

export type JobHeader = z.infer<typeof jobHeaderSchema>;

/** The header of an answer frame; the output bytes follow it in order. */
export type JobReplyHeader = z.infer<typeof jobReplySchema>;

export type JobReplyOutput = Extract<JobReplyHeader, { ok: true }>['outputs'][number];
