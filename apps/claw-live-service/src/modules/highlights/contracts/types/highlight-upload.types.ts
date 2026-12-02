/** The settings the upload size rule reads; an older policy version has no `maxUploadBytes`. */
export type HighlightUploadPolicyFacts = {
  maxSourceBytes: number;
  maxUploadBytes?: number;
};
