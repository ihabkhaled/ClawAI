import { ContextPackScope } from '@/enums';

/** i18n key for each scope memory-service accepts on a context pack. */
export const CONTEXT_PACK_SCOPE_LABEL_KEYS: Record<ContextPackScope, string> = {
  [ContextPackScope.USER]: 'memory.scopeUser',
  [ContextPackScope.WORKSPACE]: 'memory.scopeWorkspace',
  [ContextPackScope.PROJECT]: 'memory.scopeProject',
  [ContextPackScope.THREAD]: 'memory.scopeThread',
};
