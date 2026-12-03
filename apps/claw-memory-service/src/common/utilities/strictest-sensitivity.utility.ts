import { MemorySensitivity } from '../../generated/prisma';
import { MEMORY_SENSITIVITY_BY_STRICTNESS } from '../constants/memory-sensitivity.constants';

/**
 * The strictest of the given labels. A stored label is always the strictest of the
 * server's own classification and everything already known about the row, so a
 * client value can raise it and never lower it. Absent values are ignored.
 */
export function strictestSensitivity(
  ...labels: ReadonlyArray<MemorySensitivity | undefined>
): MemorySensitivity {
  return MEMORY_SENSITIVITY_BY_STRICTNESS.reduce<MemorySensitivity>(
    (strictest, label) => (labels.includes(label) ? label : strictest),
    MemorySensitivity.NORMAL,
  );
}
