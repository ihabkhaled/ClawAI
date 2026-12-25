import type { AssembledContext } from './context.types';

/** The input tokens a prompt would be held for. */
export type PromptMeasure = (context: AssembledContext) => number;
