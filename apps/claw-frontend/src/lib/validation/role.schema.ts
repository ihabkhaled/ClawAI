import { z } from 'zod';

// Mirror of apps/claw-auth-service `create-role.dto.ts`: keep the bounds and the slug pattern equal,
// or the form refuses what the server wants. Character class only (ReDoS lint rule).
const ROLE_SLUG = /^[A-Z0-9_]+$/;
// invariant(wire): mirrors the bound the auth create-role DTO enforces on the same field.
const NAME_MIN = 2;
// invariant(wire): mirrors the bound the auth create-role DTO enforces on the same field.
const NAME_MAX = 100;
// invariant(wire): mirrors the bound the auth create-role DTO enforces on the same field.
const SLUG_MIN = 2;
// invariant(wire): mirrors the bound the auth create-role DTO enforces on the same field.
const SLUG_MAX = 50;
// invariant(wire): mirrors the bound the auth create-role DTO enforces on the same field.
const DESCRIPTION_MAX = 500;

export const createRoleSchema = z.object({
  slug: z
    .string()
    .min(SLUG_MIN, `Slug must be at least ${SLUG_MIN} characters`)
    .max(SLUG_MAX, `Slug must be at most ${SLUG_MAX} characters`)
    .regex(ROLE_SLUG, 'Slug must be uppercase letters, numbers and underscores'),
  name: z
    .string()
    .min(NAME_MIN, `Name must be at least ${NAME_MIN} characters`)
    .max(NAME_MAX, `Name must be at most ${NAME_MAX} characters`),
  description: z
    .string()
    .max(DESCRIPTION_MAX, `Description must be at most ${DESCRIPTION_MAX} characters`)
    .optional(),
  isAssignable: z.boolean().optional(),
  permissions: z.array(z.string().max(128)).max(200).optional(),
});

export type CreateRoleForm = z.infer<typeof createRoleSchema>;
