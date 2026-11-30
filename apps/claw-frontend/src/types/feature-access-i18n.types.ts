import type {
  FeatureAccessErrorCode,
  FeatureAccessState,
  FeatureDenialReason,
  ProductFeature,
} from '@claw/shared-types';

import type { LiveContextBriefField } from '@/enums/live.enum';

/** Every sentence of product-feature access and the screens built with it (ADR-242). */
export type FeatureAccessTranslation = {
  names: Record<ProductFeature, string>;
  state: Record<FeatureAccessState, string>;
  reason: Record<FeatureDenialReason, string>;
  locked: {
    navHint: string;
    title: string;
    description: string;
    upgrade: string;
    dialogTitle: string;
    later: string;
  };
  hidden: {
    keepTitle: string;
    keepDescription: string;
    pageTitle: string;
    pageDescription: string;
    back: string;
  };
  unknown: { title: string; description: string };
  plan: {
    included: string;
    notIncluded: string;
    threadsUnlimited: string;
    threadsNone: string;
    threadsPerMonth: string;
    threadsTotal: string;
    threadsPerMonthAndTotal: string;
  };
  usage: {
    title: string;
    liveMinutes: string;
    jobsOfLimit: string;
    jobsUnlimited: string;
    threadsOfLimit: string;
    threadsOfTotal: string;
    threadsUnlimited: string;
    locked: string;
    unavailable: string;
    manageLive: string;
    manageHighlights: string;
  };
  threads: { revisionUnavailable: string };
  chat: { localOnlyPicker: string };
  admin: {
    planSection: string;
    planSectionHelp: string;
    threadsPerMonth: string;
    threadsLifetime: string;
    threadsHelp: string;
    noCap: string;
    threadAllowanceInvalid: string;
    byPlanTitle: string;
    byPlanHelp: string;
    needsPlanPermission: string;
    loadError: string;
    planSaved: string;
    planSaveError: string;
    ownLimits: string;
    sharedLimits: string;
    addLimits: string;
    stateFor: string;
    byRoleTitle: string;
    byRoleHelp: string;
    needsRolePermission: string;
    alwaysAllowed: string;
    roleAllowed: string;
    roleDenied: string;
  };
  lookup: {
    title: string;
    help: string;
    userId: string;
    search: string;
    invalidId: string;
    error: string;
    planUnknown: string;
    unknown: string;
    allowed: string;
    denied: string;
    minutes: string;
    months: string;
    monthRow: string;
    recentJobs: string;
    jobRow: string;
    fields: {
      plan: string;
      access: string;
      freeMinutesPerMonth: string;
      paidPerMinute: string;
      recordedVideoMax: string;
      concurrentSessions: string;
      openSessions: string;
      chargedThisMonth: string;
      jobsThisMonth: string;
      jobsDay: string;
      activeJobs: string;
      probesToday: string;
      storedClips: string;
      platformCost: string;
    };
  };
  liveAdmin: {
    planLimitsHelp: string;
    planRecordedVideo: string;
    planConcurrentSessions: string;
    platformValue: string;
    recordedVideoMax: string;
    visionBilling: string;
    visionActualCost: string;
    visionIncluded: string;
    twitchClientId: string;
    twitchHelp: string;
    contextTitle: string;
    contextHelp: string;
    contextEnabled: string;
    context: Record<LiveContextBriefField, string>;
    conflictTitle: string;
    conflictDescription: string;
    reload: string;
  };
  highlightAdmin: {
    freeAndProbesTitle: string;
    rollbackWarning: string;
    freeDailyBudget: string;
    probesPerDay: string;
    freeCostToday: string;
  };
  youtubeSetup: {
    notConfigured: string;
    configuredOff: string;
    ready: string;
    missingEncryption: string;
    missingClientId: string;
    missingSecret: string;
    missingRedirect: string;
    policyUploadsOff: string;
    stepsTitle: string;
    step1: string;
    step2: string;
    step3: string;
    step4: string;
    step5: string;
    step6: string;
  };
  rbac: {
    signOutWarning: string;
    rolePickerUnavailable: string;
    changeRoleTitle: string;
    changeRoleConfirm: string;
    copyFromUser: string;
  };
  longContext: {
    title: string;
    help: string;
    threshold: string;
    input: string;
    cachedInput: string;
    output: string;
    thresholdInvalid: string;
    allThree: string;
  };
  errors: Record<FeatureAccessErrorCode, string> & {
    sessionDetached: string;
    LIVE_SESSION_LIMIT: string;
    ROLE_NOT_ASSIGNABLE: string;
    ROLE_HAS_USERS: string;
    ROLE_SLUG_TAKEN: string;
    ROLE_SYSTEM_PROTECTED: string;
    ROLE_ADMIN_LOCKOUT: string;
  };
};
