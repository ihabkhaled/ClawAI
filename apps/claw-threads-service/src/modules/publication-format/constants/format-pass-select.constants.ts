import { z } from 'zod';

export const PASS_COLUMNS = ['id', 'revisionId', 'status', 'code', 'resultMarkdown'] as const;

export const citationsSchema = z
  .array(z.object({ evidenceId: z.string().min(1), url: z.string().url() }))
  .catch([]);
