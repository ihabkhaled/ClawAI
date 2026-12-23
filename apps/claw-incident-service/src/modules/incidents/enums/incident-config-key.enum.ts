/** Every key of `incident_config`. A switch holds `ON` or `OFF`; a missing row is OFF. */
export enum IncidentConfigKey {
  /** Accept `POST /incidents/events`. */
  INGEST = 'ingest',
  /** The extension may send. OFF: the intake refuses every batch with the same 403 as the ingest switch (ADV-207). */
  UPLOADS = 'uploads',
  /** Accept new installation keys and rotations. */
  KEY_REGISTRATION = 'key_registration',
  /** Group stored events into incidents. */
  GROUPING = 'grouping',
  /** Reserved for B6 to B9. They exist so the console shows them OFF; nothing in B4 reads them to start work. */
  TRIAGE = 'triage',
  REPAIR_JOBS = 'repair_jobs',
  PR_CREATION = 'pr_creation',
  RELEASE_AUTOMATION = 'release_automation',
  MODEL_TEAM = 'model_team',
  /** Not a switch: who is enrolled. Comma-separated user ids, or `*` for everyone. Missing or empty is nobody. */
  ENROLLED_USERS = 'enrolled_users',
}

export enum IncidentSwitchValue {
  ON = 'ON',
  OFF = 'OFF',
}
