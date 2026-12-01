import { EvidenceStatus } from '../enums/evidence-status.enum';

export const CLAIM_EXPLANATION_STATUS: ReadonlyMap<EvidenceStatus, string> = new Map<
  EvidenceStatus,
  string
>([
  [
    EvidenceStatus.VERIFIED,
    'Several independent sources report the same figure, one of them highly credible:',
  ],
  [EvidenceStatus.STRONGLY_SUPPORTED, 'Independent sources report the same figure:'],
  [EvidenceStatus.PARTIALLY_SUPPORTED, 'Only two independent sources report the same figure:'],
  [EvidenceStatus.DISPUTED, 'Independent sources report different figures:'],
  [EvidenceStatus.UNVERIFIED, 'No second independent source reports it:'],
  [EvidenceStatus.CONTRADICTED, 'More independent sources report another figure:'],
  [
    EvidenceStatus.INSUFFICIENT_EVIDENCE,
    'It rests on one weak source or a search snippet that was not read:',
  ],
]);
export const CLAIM_EXPLANATION_SUPPORT = '{COUNT} independent source(s) report it';
export const CLAIM_EXPLANATION_HIGH = 'including a highly credible one';
export const CLAIM_EXPLANATION_CONTRADICT = '{COUNT} independent source(s) report another figure';
export const CLAIM_EXPLANATION_COPIES = '{COUNT} copy(ies) of the same text not counted';
export const CLAIM_EXPLANATION_REFUTATION =
  'Some of these sentences deny it or call it a myth, so the repeated figure does not show whether the statement is true:';

/** The lead of a claim a model helped match: it says so, and never claims a shared figure. */
export const CLAIM_EXPLANATION_MODEL_STATUS: ReadonlyMap<EvidenceStatus, string> = new Map<
  EvidenceStatus,
  string
>([
  [
    EvidenceStatus.STRONGLY_SUPPORTED,
    'Independent sources appear to state the same point (compared by a model, never counted as verified):',
  ],
  [
    EvidenceStatus.PARTIALLY_SUPPORTED,
    'Two independent sources appear to state the same point (compared by a model, never counted as verified):',
  ],
  [
    EvidenceStatus.DISPUTED,
    'Independent sources appear to disagree on this point (compared by a model; read both before relying on either):',
  ],
  [
    EvidenceStatus.VERIFIED,
    'Several independent sources report the same figure, one of them highly credible, and a model matched further sources:',
  ],
  [
    EvidenceStatus.CONTRADICTED,
    'More independent sources report another figure, and a model matched further sources:',
  ],
]);
export const CLAIM_EXPLANATION_MODEL_MATCHES = '{COUNT} of these matched by a model, not by code';
