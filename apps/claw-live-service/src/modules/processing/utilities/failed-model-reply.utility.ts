import { LiveModelError } from '../errors/processing.errors';
import type { ModelReply } from '../types/processing.types';

/** The cost row of a chain that gave no answer: attempts that were billed anyway still count. */
export function failedModelReply(error: unknown): ModelReply {
  return {
    content: '',
    connector: 'none',
    model: 'none',
    latencyMs: 0,
    costMicroUsd: error instanceof LiveModelError ? error.costMicroUsd : 0,
  };
}
