import { type z } from 'zod';
import { resolveCostClassesSchema } from './resolve-cost-classes.dto';

export const resolveSnapshotsSchema = resolveCostClassesSchema.pick({ models: true });

export type ResolveSnapshotsDto = z.infer<typeof resolveSnapshotsSchema>;
