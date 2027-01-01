import type { ModelAccessor, ModelCallbackTools } from '@prisma/orm-postgres/orm-client';
import type { Expression } from '@prisma/orm-postgres/contract-builder';

import type { Contract } from '../../generated/prisma';

export type MessageCondition = (
  message: ModelAccessor<Contract, 'ChatMessage'>,
  tools: ModelCallbackTools<Contract, 'ChatMessage'>,
) => Expression<{ codecId: 'pg/bool@1'; nullable: boolean }>;
