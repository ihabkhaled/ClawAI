import type { ChatMessage } from '../../../generated/prisma';
import type { FileWork } from '../../file-turn/types/file-work.types';
import type { ContextSaveDecision } from './context-save.types';

/** A turn either was answered without a model, or goes on with what the model may read. */
export type PreModelStep =
  | { answered: true }
  | {
      answered: false;
      contextSave: ContextSaveDecision | null;
      turns: ChatMessage[];
      fileIds: string[] | undefined;
      /** A file a writer model has to make: the turn goes to the file lane whatever was routed. */
      fileWork?: FileWork;
      /** File work stepped aside for a connected platform: the turn is text, whatever was routed. */
      platformFirst?: boolean;
    };
