import type { ChatMessage } from '../../../generated/prisma';
import type { ContextSaveDecision } from './context-save.types';

/** A turn either was answered without a model, or goes on with what the model may read. */
export type PreModelStep =
  | { answered: true }
  | {
      answered: false;
      contextSave: ContextSaveDecision | null;
      turns: ChatMessage[];
      fileIds: string[] | undefined;
    };
