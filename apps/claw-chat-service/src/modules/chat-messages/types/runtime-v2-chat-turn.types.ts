import type { AssembledContext } from './context.types';
import type { FileWork } from '../../file-turn/types/file-work.types';
import type { LlmResponse } from './execution.types';
import type { RuntimeV2BoundInput } from './runtime-v2-store.types';
import type { JsonObject } from '../../../common/types/database-json.types';

/** What the file step of chat did with an agent run's chat question. */
export type RuntimeV2ChatFileStep =
  | { kind: 'reply'; response: LlmResponse; metadata: JsonObject }
  | { kind: 'continue'; fileIds?: string[]; work?: FileWork };

/** The context and the tool catalog the first model turn of a chat question runs with. */
export type RuntimeV2ChatTools = {
  context: AssembledContext;
  toolDefinitions: RuntimeV2BoundInput['toolDefinitions'];
};

/** What the first model call of a run starts from. */
export type RuntimeV2FirstTurn = {
  runtimeContext: AssembledContext;
  claimed: RuntimeV2BoundInput;
  isChat: boolean;
};
