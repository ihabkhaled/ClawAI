import type { ContextPackItem } from '../../../../generated/prisma';
import { columnsWithout } from '../columns-without.utility';

/** For the `include` of pack items, which the narrowed collections do not reach. */
export const CONTEXT_PACK_ITEM_COLUMNS = columnsWithout<ContextPackItem, 'embedding'>(
  'ContextPackItem',
  ['embedding'],
);
