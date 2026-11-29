import type { PublicationSafetyFindingKind } from './publication-safety.types';

/** One value its author consented to publish: only its hash is kept. */
export type PublicationSafetyConsent = {
  kind: PublicationSafetyFindingKind;
  hash: string;
  consentedAt: string;
};

export type ResolvableRevision = {
  id: string;
  safetyApproved: boolean;
  judgeScore: number | null;
  criticScore: number | null;
  markdown: string;
  citations: Array<{ evidenceId: string; url: string }>;
  gapsDisclosed: boolean;
};

export type ResolvedRevisionInput = {
  baseRevisionId: string;
  content: {
    markdown: string;
    citations: Array<{ evidenceId: string; url: string }>;
    gapsDisclosed?: boolean;
  };
  judgeScore: number;
  criticScore: number;
  idempotencyKey: string;
  consents: PublicationSafetyConsent[];
};

export type PublicationSafetyResolutionResult = {
  revisionId: string;
  status: string;
  reviewJobId: string | null;
};
