import { z } from 'zod';

/** The two fields this service reads from connector-service's internal config answer. */
export const ollamaConnectorConfigSchema = z.object({
  apiKey: z.string().min(1).optional(),
  baseUrl: z.string().nullish(),
});
