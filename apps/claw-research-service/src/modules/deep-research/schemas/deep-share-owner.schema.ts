import { z } from 'zod';

/** auth-service's `POST /internal/users/blocked`: the asked ids that may not act right now. */
export const blockedAccountsSchema = z.object({ blocked: z.array(z.string()) });
