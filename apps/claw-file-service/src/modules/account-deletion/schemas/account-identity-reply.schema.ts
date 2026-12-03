import { z } from 'zod';

/** auth-service's "no such user". A 404 without this code is a wrong route, not an answer. */
export const accountGoneReplySchema = z.object({
  statusCode: z.literal(404),
  code: z.literal('ENTITY_NOT_FOUND'),
});

/** auth-service's answer for a user it still has. */
export const accountIdentityReplySchema = z.object({
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
});
