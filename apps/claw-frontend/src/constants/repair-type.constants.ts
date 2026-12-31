import { RepairType } from '@/enums/repair-type.enum';

/** The words for each repair type, shown on the badges of a repaired answer. */
export const REPAIR_TYPE_LABEL_KEYS: Readonly<Record<RepairType, string>> = {
  [RepairType.SCHEMA]: 'repair.schemaLabel',
  [RepairType.FORMAT]: 'repair.formatLabel',
  [RepairType.COMPLETENESS]: 'repair.completenessLabel',
  [RepairType.FACTUALITY]: 'repair.factualityLabel',
};
