/** The per-unit price fields of a model price row; each value is the request and row property name. */
export enum ModelCostPerUnitField {
  IMAGE = 'imagePerUnitMicroUsd',
  VIDEO = 'videoPerUnitMicroUsd',
  AUDIO = 'audioPerUnitMicroUsd',
  SPEECH = 'ttsPerCharacterMicroUsd',
  SEARCH = 'searchCallPerUnitMicroUsd',
  TOOL = 'toolCallPerUnitMicroUsd',
}
