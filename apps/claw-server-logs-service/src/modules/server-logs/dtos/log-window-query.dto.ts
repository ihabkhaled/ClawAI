import { z } from 'zod';

import { LOG_WINDOW_MAX_MS, LOG_WINDOW_SERVICES } from '../constants/log-window.constants';

export const logWindowQuerySchema = z
  .object({
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
    services: z
      .string()
      .max(1_000)
      .transform((value) => value.split(','))
      .pipe(z.array(z.enum(LOG_WINDOW_SERVICES)).min(1).max(LOG_WINDOW_SERVICES.length)),
    requestId: z
      .string()
      .regex(/^[A-Za-z0-9._:-]{1,200}$/u)
      .optional(),
  })
  .strict()
  .refine((query) => Date.parse(query.to) > Date.parse(query.from), {
    message: 'to must be after from',
    path: ['to'],
  })
  .refine((query) => Date.parse(query.to) - Date.parse(query.from) <= LOG_WINDOW_MAX_MS, {
    message: 'the window may not exceed 10 minutes',
    path: ['to'],
  });

export type LogWindowQueryDto = z.infer<typeof logWindowQuerySchema>;
