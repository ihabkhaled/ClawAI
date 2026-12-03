import { type z } from 'zod';

import { type alertEnvSchema } from './app-config.schema';

export type AlertEnv = z.infer<typeof alertEnvSchema>;
