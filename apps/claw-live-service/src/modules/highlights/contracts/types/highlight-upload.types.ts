/** The settings the upload size rule reads; an older policy version has no `maxUploadBytes`. */
export type HighlightUploadPolicyFacts = {
  maxSourceBytes: number;
  maxUploadBytes?: number;
};

/** The setting the per-user open-bytes rule reads; an older policy version has none. */
export type HighlightOpenUploadPolicyFacts = {
  maxOpenUploadBytesPerUser?: number;
};
