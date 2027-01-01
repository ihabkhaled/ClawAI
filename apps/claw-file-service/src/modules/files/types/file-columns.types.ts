import type { ModelAccessor } from '@prisma/orm-postgres/orm-client';
import type { Expression } from '@prisma/orm-postgres/contract-builder';
import type { AndExpr, OrExpr } from '@prisma/orm-postgres/relational-core/ast';

import type { Contract } from '../../../generated/prisma';

/** A condition on a `files` row, for `where(...)` and for joining with `and`, `or` and `not`. */
export type FileCondition = (
  file: ModelAccessor<Contract, 'File'>,
) => Expression<{ codecId: 'pg/bool@1'; nullable: boolean }> | AndExpr | OrExpr;
