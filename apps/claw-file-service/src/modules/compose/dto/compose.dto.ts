import { assembleSpecSchema, jobHeaderSchema, motionSpecSchema } from '@claw/shared-convert';
import { z } from 'zod';

import { MAX_COMPOSE_ID_CHARS, MAX_COMPOSE_NAME_CHARS } from '../constants/compose.constants';
import { ComposeKind } from '../enums/compose-kind.enum';

const id = z.string().min(1).max(MAX_COMPOSE_ID_CHARS);
const { locale } = jobHeaderSchema.shape;

const shared = {
  userId: id,
  /** Names this render for Stop and for a repeated delivery of the same request. */
  requestId: id,
  outputName: z.string().min(1).max(MAX_COMPOSE_NAME_CHARS).optional(),
  locale,
};

/** Shapes only: the asset rights, sizes and formats are judged after, against the user's own files. */
export const composeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...shared, kind: z.literal(ComposeKind.MOTION), spec: motionSpecSchema }),
  z.strictObject({ ...shared, kind: z.literal(ComposeKind.ASSEMBLE), spec: assembleSpecSchema }),
]);

export type ComposeDto = z.infer<typeof composeSchema>;

export const composeStopSchema = z.strictObject({ userId: id, requestId: id });

export type ComposeStopDto = z.infer<typeof composeStopSchema>;
