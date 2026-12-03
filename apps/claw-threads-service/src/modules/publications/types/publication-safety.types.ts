export type PublicationSafetyReason = 'POSSIBLE_SECRET' | 'POSSIBLE_PII';

export type PublicationSafetyResult = {
  approved: boolean;
  reasons: PublicationSafetyReason[];
};

export type PublicationSafetyFindingKind = 'SECRET' | 'EMAIL' | 'CARD' | 'ACCOUNT' | 'SSN' | 'IBAN';

/** One scanner match as `[start, end)`, before overlapping matches are merged. */
export type SensitiveHit = {
  kind: PublicationSafetyFindingKind;
  range: [number, number];
};

/** A flagged value's place in the article. Never logged or returned as it is. */
export type PublicationSensitiveSpan = {
  kind: PublicationSafetyFindingKind;
  start: number;
  end: number;
  value: string;
  consentable: boolean;
};

/** One flagged passage, shown only to the owner who wrote it. Secrets and card numbers are masked. */
export type PublicationSafetyFinding = {
  reason: PublicationSafetyReason;
  kind: PublicationSafetyFindingKind;
  excerpt: string;
  /** The author may keep this one after an explicit confirmation. */
  consentable: boolean;
};

/** A blocked draft as the owner sees it. */
export type PublicationSafetyBlock = {
  reasons: string[];
  findings: PublicationSafetyFinding[];
  canRedact: boolean;
  canConsent: boolean;
};

export type PublicationSafetyReport = PublicationSafetyResult & {
  findings: PublicationSafetyFinding[];
};
