/** The priced part a call belongs to. Every call is the base part until a job stores its quote's parts. */
export const DEEP_BASE_LINE_KEY = 'BASE';

/** The social round on the topic happens once, so it has one id: a restarted worker never pays it twice. */
export const DEEP_SOCIAL_OPERATION_ID = 'social';

/** A gap round asks social at most once, so its number makes the id. */
export const deepSocialFollowUpOperationId = (round: number): string =>
  `${DEEP_SOCIAL_OPERATION_ID}:gap:${String(round)}`;

export const DEEP_JOB_MONEY_REFUSED_MESSAGE_KEY = 'research.deep.job_money_spent';
