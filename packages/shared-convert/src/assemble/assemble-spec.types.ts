import type { z } from 'zod';

import type { ASSEMBLE_FPS, ASSEMBLE_HEIGHTS, ASSEMBLE_SHAPES } from './assemble.constants';
import type { assembleSpecSchema } from './assemble-spec.schema';

export type AssembleSpec = z.infer<typeof assembleSpecSchema>;
export type AssembleClip = AssembleSpec['clips'][number];
export type AssembleCaption = AssembleSpec['captions'][number];
export type AssembleShape = (typeof ASSEMBLE_SHAPES)[number];
export type AssembleHeight = (typeof ASSEMBLE_HEIGHTS)[number];
export type AssembleFps = (typeof ASSEMBLE_FPS)[number];
