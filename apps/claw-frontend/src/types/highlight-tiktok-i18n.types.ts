import type { HighlightTiktokPostStatus, HighlightTiktokPrivacy } from '@claw/shared-types';

import type { HighlightTiktokFailReason } from '@/enums/highlight-tiktok-fail-reason.enum';
import type { HighlightErrorMessage } from '@/enums/highlight.enum';

/** `highlights.admin.tiktok*`: the TikTok app form and the labels of its policy settings. */
export type HighlightTiktokAdminTranslation = {
  tiktokTitle: string;
  tiktokClientKey: string;
  tiktokSecretRequired: string;
  tiktokPullUrlPrefix: string;
  tiktokCopyPullUrl: string;
  tiktokAudited: string;
  tiktokAuditedHint: string;
  tiktokNotConfigured: string;
  tiktokMissingKey: string;
  tiktokMissingRedirect: string;
  tiktokUpdatedAt: string;
  tiktokStepsTitle: string;
  tiktokStep1: string;
  tiktokStep2: string;
  tiktokStep3: string;
  tiktokStep4: string;
  tiktokStep5: string;
  tiktokStep6: string;
  tiktokScheduleMaxGapMinutes: string;
  tiktokDefaultGapMinutes: string;
  tiktokScheduleMaxHoldHours: string;
  tiktokScheduleLateGraceMinutes: string;
  tiktokDailyPostsPerAccount: string;
  tiktokMaxAccountsPerUser: string;
  tiktokMaxPendingPostsPerUser: string;
  tiktokMaxHeldBytes: string;
  tiktokPullUrlMinutes: string;
  tiktokMaxPostAttempts: string;
  tiktokProcessingTimeoutHours: string;
  tiktokRetryDelayMinutes: string;
};

/**
 * TikTok's part of the `highlights` namespace (`locales/highlights/tiktok/<locale>.ts`), spread into
 * each locale's `highlights` object.
 */
export type HighlightTiktokLocaleTranslation = {
  tiktok: {
    cardTitle: string;
    cardDescription: string;
    loading: string;
    error: string;
    notConfigured: string;
    disabled: string;
    noAccounts: string;
    connect: string;
    connectAnother: string;
    reconnect: string;
    disconnect: string;
    disconnectTitle: string;
    disconnectDescription: string;
    disconnected: string;
    connectError: string;
    adminSetup: string;
    termsLink: string;
    privacyLink: string;
    callbackTitle: string;
    callbackWorking: string;
    callbackConnected: string;
    callbackDenied: string;
    callbackInvalid: string;
    callbackBack: string;
    postClip: string;
    postAll: string;
    ownChannelNeeded: string;
    dialogTitle: string;
    dialogAllTitle: string;
    dialogDescription: string;
    accountLabel: string;
    postingAs: string;
    creatorLoading: string;
    creatorError: string;
    clipsTitle: string;
    titleLabel: string;
    titleCount: string;
    preview: string;
    previewLabel: string;
    tooLong: string;
    noClips: string;
    privacyLabel: string;
    privacyPlaceholder: string;
    unauditedNote: string;
    brandedPrivateNote: string;
    brandedUnaudited: string;
    interactionsTitle: string;
    allowComment: string;
    allowDuet: string;
    allowStitch: string;
    interactionDisabled: string;
    disclosureLabel: string;
    disclosureHint: string;
    yourBrand: string;
    yourBrandHint: string;
    brandedContent: string;
    brandedContentHint: string;
    labelPromotional: string;
    labelPartnership: string;
    disclosureRequired: string;
    /** `{music}` becomes the link. */
    consentMusic: string;
    /** `{policy}` and `{music}` become links. */
    consentBranded: string;
    musicLink: string;
    brandedPolicyLink: string;
    processingNote: string;
    deleteNote: string;
    submit: string;
    submitSchedule: string;
    queued: string;
    submitError: string;
    sourceNotOwned: string;
    needsAccount: string;
    needsPrivacy: string;
    needsConsent: string;
    needsRights: string;
    startLabel: string;
    startHint: string;
    previewTitle: string;
    previewHint: string;
    timeLabel: string;
    holdRule: string;
    dailyRule: string;
    rollsOver: string;
    problems: { gapTooLarge: string; tooFar: string; firstTooLate: string };
    postsTitle: string;
    postsError: string;
    scheduledFor: string;
    postedAt: string;
    cancel: string;
    cancelError: string;
    /** Shown for a reason TikTok gave that has no sentence of its own below; `{reason}` is TikTok's word. */
    failReason: string;
    /** One plain sentence per reason TikTok gives that a user can understand or act on. */
    failReasons: Record<HighlightTiktokFailReason, string>;
    processingHint: string;
    publishedHint: string;
    untitledClip: string;
  };
  tiktokPrivacy: Record<HighlightTiktokPrivacy, string>;
  tiktokStatus: Record<HighlightTiktokPostStatus, string>;
  admin: HighlightTiktokAdminTranslation;
  errors: Record<Extract<`${HighlightErrorMessage}`, `tiktok${string}`>, string>;
};
