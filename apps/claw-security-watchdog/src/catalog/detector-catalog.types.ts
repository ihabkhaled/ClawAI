/**
 * Plain-words guidance for one `rawEvidence.kind`. One source feeds the dashboard's alert detail, the
 * alert email and the generated detector catalog document.
 */
export interface DetectorGuidance {
  /** Short name, no trailing full stop. */
  title: string;
  /** What happened, in one or two plain sentences. */
  meaning: string;
  /** Ordinary things that raise it. */
  falsePositives: string;
  /** What the operator should look at first. */
  check: string;
  /** When it stops being noise and needs action. */
  escalate: string;
}

export interface DetectorCatalogEntry extends DetectorGuidance {
  /** Which watcher emits it, as the dashboard names domains. */
  watcher: string;
}
