import { ThreadSafetyFindingKind } from '@/enums/thread-safety-finding-kind.enum';

/** Label per kind of finding. A plain map so the key reference test sees every key. */
export const THREAD_SAFETY_KIND_KEYS: Readonly<Record<ThreadSafetyFindingKind, string>> = {
  [ThreadSafetyFindingKind.Secret]: 'chat.threadFixSafetyKindSecret',
  [ThreadSafetyFindingKind.Email]: 'chat.threadFixSafetyKindEmail',
  [ThreadSafetyFindingKind.Card]: 'chat.threadFixSafetyKindCard',
  [ThreadSafetyFindingKind.Account]: 'chat.threadFixSafetyKindAccount',
  [ThreadSafetyFindingKind.Ssn]: 'chat.threadFixSafetyKindSsn',
  [ThreadSafetyFindingKind.Iban]: 'chat.threadFixSafetyKindIban',
};

/** Spent only if a hidden or consented draft still needs a first review. */
export const THREAD_SAFETY_REVIEW_CAP_MICRO_USD = 500_000;
