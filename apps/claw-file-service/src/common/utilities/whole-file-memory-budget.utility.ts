import {
  WHOLE_FILE_MEMORY_BUDGET_BYTES,
  WHOLE_FILE_MEMORY_BYPASS_BYTES,
  WHOLE_FILE_MEMORY_MAX_WAIT_MS,
} from '../constants/whole-file-memory.constants';
import { ByteBudget } from './byte-budget.utility';

/**
 * The one budget every piece of work on a whole uploaded file shares: finishing an upload (reading
 * the pieces, the checks, the database write) and extracting its text. See
 * `whole-file-memory.constants.ts` for why.
 */
export const wholeFileMemoryBudget = new ByteBudget(
  WHOLE_FILE_MEMORY_BUDGET_BYTES,
  WHOLE_FILE_MEMORY_BYPASS_BYTES,
  WHOLE_FILE_MEMORY_MAX_WAIT_MS,
);
