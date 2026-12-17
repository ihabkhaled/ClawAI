import { z } from 'zod';

/** The `config` of a template row, checked every time it is read: an admin can edit the row. */
export const templateConfigSchema = z.object({
  publicConfig: z.record(z.string(), z.unknown()),
  engines: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        label: z.string().min(1).max(80),
        overlay: z.record(z.string(), z.unknown()),
      }),
    )
    .max(40)
    .optional(),
  needsKey: z.boolean().optional(),
  blank: z.boolean().optional(),
});
