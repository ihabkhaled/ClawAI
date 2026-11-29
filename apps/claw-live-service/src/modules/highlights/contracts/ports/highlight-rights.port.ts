/** Rights attestations. Provided by jobs under HIGHLIGHT_RIGHTS_PORT. */
export type RightsPort = {
  /** True when the user attested to the current rights version for this job. */
  hasAttestation(userId: string, jobId: string): Promise<boolean>;
};
