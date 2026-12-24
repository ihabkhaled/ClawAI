import { ModelCostPerUnitField } from '@/enums/model-cost-per-unit-field.enum';

/** The per-unit price fields in the order the form shows them. */
export const MODEL_COST_PER_UNIT_FIELDS: ReadonlyArray<{
  field: ModelCostPerUnitField;
  labelKey: string;
}> = [
  { field: ModelCostPerUnitField.IMAGE, labelKey: 'adminModelCosts.perUnit.image' },
  { field: ModelCostPerUnitField.VIDEO, labelKey: 'adminModelCosts.perUnit.video' },
  { field: ModelCostPerUnitField.AUDIO, labelKey: 'adminModelCosts.perUnit.audio' },
  { field: ModelCostPerUnitField.SPEECH, labelKey: 'adminModelCosts.perUnit.speech' },
  { field: ModelCostPerUnitField.SEARCH, labelKey: 'adminModelCosts.perUnit.search' },
  { field: ModelCostPerUnitField.TOOL, labelKey: 'adminModelCosts.perUnit.tool' },
];
