import type { SaveIntentTarget } from './save-intent-target.enum';

/** Memory types a chat save may pick; mirrors memory-service's MemoryType. */
export type SaveIntentMemoryType = 'FACT' | 'PREFERENCE' | 'INSTRUCTION' | 'SUMMARY';

/**
 * One place a writing sentence hands over to a separate request (", then draw …"): where it starts
 * in the lower-cased sentence and its text, from the comma or space to the space after the connector.
 */
export type WritingHandover = { index: number; text: string };

export type SaveToContextIntent = {
  target: SaveIntentTarget;
  /** Only meaningful for MEMORY; FACT unless the wording says otherwise. */
  memoryType: SaveIntentMemoryType;
  /**
   * What follows the command in the same message, trimmed. Empty when the
   * command stands alone ("save this as memory") — the caller then saves the
   * previous message, or asks which one.
   */
  content: string;
};
