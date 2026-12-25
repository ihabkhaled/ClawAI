import { z } from 'zod';

/** `?capabilities=desktop-screen`: the client knows the `desktopUse` field. Other values change nothing. */
export const effectivePolicyQuerySchema = z.object({
  capabilities: z.string().max(64).optional(),
});

export type EffectivePolicyQueryDto = z.infer<typeof effectivePolicyQuerySchema>;
