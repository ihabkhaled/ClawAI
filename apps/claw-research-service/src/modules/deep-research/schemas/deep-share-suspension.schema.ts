import { z } from 'zod';

/** What `user.deactivated` carries that is needed here. */
export const userSuspendedEventSchema = z.object({ userId: z.string().min(1).max(100) });
