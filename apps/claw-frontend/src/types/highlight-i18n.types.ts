import type {
  HighlightAspect,
  HighlightCategory,
  HighlightCategoryPack,
  HighlightClipFraming,
  HighlightClipStatus,
  HighlightJobStatus,
  HighlightModerationFlag,
  HighlightPublicationStatus,
  HighlightRenditionAspect,
  HighlightStage,
  HighlightStageStatus,
  HighlightVisibility,
  HighlightYoutubeAccountStatus,
} from '@claw/shared-types';

import type { HighlightErrorMessage } from '@/enums/highlight.enum';
import type {
  HighlightTiktokAdminTranslation,
  HighlightTiktokLocaleTranslation,
} from '@/types/highlight-tiktok-i18n.types';
import type { PluralForms } from '@/types/plugin-qa-fixes-i18n.types';

/**
 * The `highlights` namespace (`lib/i18n/locales/highlights/<locale>.ts`). One file per locale, so a
 * missing key is a type error. Enum-keyed records force a label for every wire value.
 */
export type HighlightsLocaleTranslation = {
  nav: { highlights: string; adminHighlights: string };
  list: {
    title: string;
    description: string;
    newJob: string;
    empty: string;
    emptyDescription: string;
    loading: string;
    error: string;
    loadMore: string;
    open: string;
    untitled: string;
    clipsReady: string;
    spent: string;
    deleteTitle: string;
    deleteDescription: string;
    deleted: string;
    deleteError: string;
    spentCovered: string;
    spentNothing: string;
    spentUnknown: string;
    /** The link to the public page that explains the feature. */
    howItWorks: string;
    /** `/highlights` tabs: in-progress jobs vs finished/failed/cancelled ones. */
    tabActive: string;
    tabPrevious: string;
    searchPlaceholder: string;
    previousEmpty: string;
    previousEmptyDescription: string;
    searchEmpty: string;
    searchEmptyDescription: string;
    /** `{page}`: the Previous jobs tab's own pager (mirrors `admin.pageNumber`). */
    pageNumber: string;
    /** `{amount}`: a job that made no clips gave its money back (ADR-280). */
    refunded: string;
    refundPending: string;
  };
  gate: { featureOff: string; planBlocked: string; planLink: string };
  /** How long a job's results can be downloaded, and what happens after (ADR-249). */
  retention: {
    /** `{count}` hours: said before paying and while the job runs. */
    notice: PluralForms;
    deadlineTitle: string;
    deadline: string;
    lessThanMinute: string;
    afterDeadline: string;
    uploadsStop: string;
    expiredTitle: string;
    expiredBody: string;
    listDeadline: string;
    listExpired: string;
    /** Under the shared "what you made stays here" notice, which says nothing about time. */
    gateNote: string;
  };
  wizard: {
    title: string;
    description: string;
    stepsLabel: string;
    stepSource: string;
    stepModels: string;
    stepOutput: string;
    stepPublish: string;
    urlLabel: string;
    urlPlaceholder: string;
    check: string;
    sourceReady: string;
    sourceDuration: string;
    sourcePlatform: string;
    sourceQuality: string;
    limitSource: string;
    limitMonthly: string;
    modelsHint: string;
    /** Used instead when the fewest and the most picks are the same number. */
    modelsHintExact: PluralForms;
    /** Added to the hint only when the policy asks for seeing picks. */
    modelsHintVision: string;
    /** The plain notice when fewer than 2 picks can see images. */
    framesNotice: string;
    /** Added when auto-upload is on: it needs the frame check, which such picks cannot pass. */
    framesNoticeUpload: string;
    modelsSelected: string;
    modelsVisionSelected: string;
    modelsSearch: string;
    modelsEmpty: string;
    modelsNotEnough: string;
    modelsRemove: string;
    modelsLeadHint: string;
    clipCountLabel: string;
    clipCountHint: string;
    clipMinLabel: string;
    clipMaxLabel: string;
    clipLengthHint: string;
    categoriesLabel: string;
    categoriesHint: string;
    aspectLabel: string;
    languageLabel: string;
    languageHint: string;
    noteLabel: string;
    notePlaceholder: string;
    /** "Instructions for the AI" about titles, descriptions and tags. */
    styleLabel: string;
    styleHint: string;
    stylePlaceholder: string;
    invalidClipCount: string;
    invalidClipLength: string;
    invalidCategories: string;
    invalidModels: PluralForms;
    narratedNote: string;
    modelsError: string;
    modelsPartial: string;
  };
  /** The video-file source of a new job (ADR-254). */
  upload: {
    tabsLabel: string;
    tabLink: string;
    tabFile: string;
    dropTitle: string;
    choose: string;
    formats: string;
    limitLength: string;
    limitSize: string;
    selected: string;
    starting: string;
    checking: string;
    preflight: string;
    uploading: string;
    paused: string;
    waiting: string;
    needsFile: string;
    unfinished: string;
    ready: string;
    failed: string;
    pause: string;
    resume: string;
    stop: string;
    dispose: string;
    keep: string;
    stopTitle: string;
    stopBody: string;
    disposeTitle: string;
    disposeBody: string;
    keptUntil: string;
    lengthUnchecked: string;
    chooseSame: string;
    continue: string;
    later: string;
    discard: string;
    promptTitle: string;
    promptDone: string;
    promptBody: string;
    startAgain: string;
    widgetLabel: string;
    open: string;
    move: string;
    minimize: string;
    expand: string;
    duration: {
      minutes: string;
      hours: string;
      hoursMinutes: string;
    };
    retry: string;
    another: string;
    instead: string;
    insteadHint: string;
    platformName: string;
    errors: {
      wrongType: string;
      fileTooBig: string;
      unsupported: string;
      unreadable: string;
      incomplete: string;
      tooLong: string;
      tooLarge: string;
      busy: string;
      connection: string;
      failed: string;
      expired: string;
      tooLongExact: string;
      tooTall: string;
      tooManyPixels: string;
      fileGone: string;
      serverGone: string;
      wrongFile: string;
      otherTab: string;
    };
  };
  publish: {
    title: string;
    downloadAlways: string;
    autoUploadLabel: string;
    autoUploadHint: string;
    /** Under the visibility of automatic uploads: private is the default. */
    autoUploadVisibilityHint: string;
    autoUploadPublicNote: string;
    autoUploadBothNote: string;
    accountLabel: string;
    visibilityLabel: string;
    madeForKidsLabel: string;
    paidPromotionLabel: string;
    syntheticMediaLabel: string;
    declarationsHint: string;
    answerPlaceholder: string;
    notifySubscribers: string;
    rightsLabel: string;
    rightsHint: string;
    youtubeSource: string;
    youtubeNotConfigured: string;
    youtubeDisabled: string;
    needsAccount: string;
    needsRights: string;
    needsDeclarations: string;
    termsNotice: string;
    termsLink: string;
    privacyLink: string;
    accessLink: string;
  };
  /** Running an unsuccessful job again with the same choices. */
  retry: {
    button: string;
    /** Shown when a failed job was put back in the queue to carry on. */
    continued: string;
    continueError: string;
    loading: string;
    loadError: string;
    prefilled: string;
    keptUpload: string;
    fileGone: string;
    /** `{models}` is the list of names. */
    modelsGone: string;
    modelUnavailable: string;
  };
  estimate: {
    title: string;
    loading: string;
    error: string;
    range: string;
    about: string;
    /** "1 minute of video", "2 minutes of video": every plural form the language needs. */
    sourceMinutes: PluralForms;
    renditions: string;
    approveLabel: string;
    approveHint: string;
    approveInvalid: string;
    modelRefused: string;
    visionNeeded: string;
    priceNote: string;
    start: string;
    covered: string;
    modelsCovered: string;
    /** `{tokens}`: a number already formatted for the language. */
    dailyTokens: string;
  };
  categories: Record<HighlightCategory, string>;
  packs: Record<HighlightCategoryPack, string>;
  aspects: Record<HighlightAspect | HighlightRenditionAspect, string>;
  framings: Record<HighlightClipFraming, string>;
  visibility: Record<HighlightVisibility, string>;
  stages: Record<HighlightStage, string>;
  stageStatus: Record<HighlightStageStatus, string>;
  jobStatus: Record<HighlightJobStatus, string>;
  clipStatus: Record<HighlightClipStatus, string>;
  publicationStatus: Record<HighlightPublicationStatus, string>;
  accountStatus: Record<HighlightYoutubeAccountStatus, string>;
  flags: Record<HighlightModerationFlag, string>;
  job: {
    back: string;
    loading: string;
    error: string;
    progressTitle: string;
    progressLabel: string;
    canLeave: string;
    stageUnits: string;
    reconnecting: string;
    connectionLost: string;
    refresh: string;
    activityTitle: string;
    researchTitle: string;
    judgedBy: string;
    walletCharged: string;
    walletCovered: string;
    walletNothing: string;
    walletUnknown: string;
    /** `{amount}`: the job made no clips, so this went back to the wallet. */
    walletRefunded: string;
    walletRefundPending: string;
    approvedCap: string;
    cancel: string;
    cancelTitle: string;
    cancelDescription: string;
    cancelConfirm: string;
    cancelError: string;
    pausedTitle: string;
    pausedCredits: string;
    pausedCap: string;
    pausedTokens: string;
    seePlans: string;
    addCredit: string;
    resumeAmountLabel: string;
    resume: string;
    resumeError: string;
    failedTitle: string;
    failureSideUser: string;
    failureSideSystem: string;
    failureReasonsTitle: string;
    failureReasonLine: string;
    partialNote: string;
    framesNotChecked: string;
  };
  clips: {
    title: string;
    emptyRunning: string;
    empty: string;
    loading: string;
    error: string;
    sortLabel: string;
    sortRank: string;
    sortTime: string;
    filterLabel: string;
    filterAll: string;
    rank: string;
    score: string;
    sourceRange: string;
    posterAlt: string;
    play: string;
    stop: string;
    mediaError: string;
    captionsTrack: string;
    download: string;
    downloadError: string;
    titleLabel: string;
    descriptionLabel: string;
    tagsLabel: string;
    copyTitle: string;
    copyDescription: string;
    copyTags: string;
    copied: string;
    saved: string;
    saveError: string;
    editNote: string;
    counter: string;
    titleRequired: string;
    titleTooLong: string;
    descriptionTooLong: string;
    tagsTooLong: string;
    noAngleBrackets: string;
    deleteTitle: string;
    deleteDescription: string;
    deleteError: string;
    why: string;
    whyVotes: string;
    whyEvidence: string;
    agreementHigh: string;
    agreementMixed: string;
    boundaryHard: string;
    framesDisputed: string;
    framesUnchecked: string;
    proposedBy: string;
  };
  /** A new cut of one clip: new start and end, shape, framing, captions (ADR-280). */
  maybe: {
    title: string;
    description: string;
    score: string;
    sourceRange: string;
    cost: string;
    free: string;
    pick: string;
    pickLabel: string;
    confirmTitle: string;
    confirmDescription: string;
    confirmRaise: string;
    confirm: string;
    started: string;
    error: string;
    loadError: string;
    busy: string;
    locked: string;
  };
  recut: {
    open: string;
    title: string;
    description: string;
    start: string;
    end: string;
    timeHint: string;
    shape: string;
    framing: string;
    captions: string;
    captionsHint: string;
    submit: string;
    running: string;
    /** `{reason}` is the translated error. */
    failed: string;
    error: string;
    timeInvalid: string;
    /** `{seconds}` */
    tooShort: string;
    /** `{seconds}` */
    tooLong: string;
    /** `{time}`: where the source video ends. */
    pastEnd: string;
    noOverlap: string;
  };
  /** Publishing at spaced times instead of at once. */
  schedule: {
    whenLabel: string;
    now: string;
    later: string;
    publicNote: string;
    uploadNote: string;
    startLabel: string;
    timeZone: string;
    gapLabel: string;
    gapHint: string;
    previewTitle: string;
    previewHint: string;
    timeLabel: string;
    submit: string;
    /** `{lead}` minutes and `{days}` days: the soonest and latest a schedule may start. */
    startHint: string;
    problems: {
      noStart: string;
      gapInvalid: string;
      noTime: string;
    };
  };
  publication: {
    upload: string;
    uploadAll: string;
    connectOwnChannel: string;
    dialogTitle: string;
    dialogAllTitle: string;
    aspectLabel: string;
    submit: string;
    queued: string;
    error: string;
    view: string;
    studio: string;
    cancel: string;
    retry: string;
    retryUnknownTitle: string;
    retryUnknownDescription: string;
    retryUnknownConfirm: string;
    retriesAt: string;
    uploadedPercent: string;
    /** The state of an upload YouTube holds until its time. */
    scheduled: string;
    /** `{time}` is the set publish time in the reader's time zone. */
    scheduledFor: string;
    pauseScheduleHint: string;
    changeVisibility: string;
    /** `{visibility}` is the translated visibility of an automatic upload. */
    automaticVisibility: string;
    actionError: string;
    linkRemoved: string;
  };
  youtube: {
    cardTitle: string;
    cardDescription: string;
    loading: string;
    error: string;
    connect: string;
    reconnect: string;
    disconnect: string;
    disconnectTitle: string;
    disconnectDescription: string;
    disconnected: string;
    connectError: string;
    adminSetup: string;
    downloadScopeGranted: string;
    noAccounts: string;
    /** "Pick one of my YouTube videos" on step 1 of the new-job wizard (ADR-260). */
    pickerOpen: string;
    pickerTabsLabel: string;
    pickerTabVideos: string;
    pickerTabLive: string;
    pickerLiveEmpty: string;
    pickerLiveNotEnabled: string;
    pickerTitle: string;
    pickerLoading: string;
    pickerEmpty: string;
    pickerError: string;
    pickerMore: string;
    pickerStudio: string;
    pickerStudioHint: string;
    callbackTitle: string;
    callbackWorking: string;
    callbackConnected: string;
    callbackDenied: string;
    callbackInvalid: string;
    callbackBack: string;
  };
  tiktok: HighlightTiktokLocaleTranslation['tiktok'];
  tiktokPrivacy: HighlightTiktokLocaleTranslation['tiktokPrivacy'];
  tiktokStatus: HighlightTiktokLocaleTranslation['tiktokStatus'];
  admin: HighlightTiktokAdminTranslation & {
    title: string;
    description: string;
    loading: string;
    error: string;
    saved: string;
    saveError: string;
    overviewTitle: string;
    activeJobs: string;
    queuedJobs: string;
    jobsDay: string;
    failedDay: string;
    diskUsed: string;
    freeDisk: string;
    notMeasured: string;
    youtubeInserts: string;
    providerCost: string;
    tabOverview: string;
    tabJobs: string;
    pageNumber: string;
    jobsTitle: string;
    jobsEmpty: string;
    columnUser: string;
    columnStatus: string;
    unpaidDailyLimitMicroUsd: string;
    columnFailure: string;
    failureSideUser: string;
    failureSideSystem: string;
    columnPlatform: string;
    columnProgress: string;
    columnCharged: string;
    columnCreated: string;
    stop: string;
    stopTitle: string;
    stopDescription: string;
    stopped: string;
    policyTitle: string;
    policyVersion: string;
    featureEnabled: string;
    killSwitch: string;
    uploadsEnabled: string;
    wordTimingEnabled: string;
    fileSourceEnabled: string;
    youtubeDownloadScopeEnabled: string;
    youtubeDownloadScopeHint: string;
    youtubeDownloadEnabled: string;
    youtubeDownloadEnabledHint: string;
    maxUploadGib: string;
    maxOpenUploadMibPerUser: string;
    freeMaxOpenUploadMibPerUser: string;
    freeUploadSharePercent: string;
    failedUploadRetentionHours: string;
    partialUploadRetentionHours: string;
    uploadsPerDayFloor: string;
    youtubeMaxAccountsPerUser: string;
    youtubeOpenPublicationsPerUser: string;
    youtubeScheduleMaxGapMinutes: string;
    youtubeScheduleMinLeadMinutes: string;
    youtubeScheduleLateLeadMinutes: string;
    youtubeScheduleMaxDaysAhead: string;
    maxSearchesPerJob: string;
    candidatesPerClip: string;
    providerWordMinMatchPercent: string;
    maxCandidates: string;
    deniedPlatforms: string;
    deniedPlatformsHint: string;
    plansTitle: string;
    planEnabled: string;
    defaultPlan: string;
    limitsTitle: string;
    jobsPerMonth: string;
    jobsPerDay: string;
    concurrentJobs: string;
    maxSourceSeconds: string;
    maxClips: string;
    maxOutputHeight: string;
    pricePerMinute: string;
    pricePerRendition: string;
    maxStoredMib: string;
    blankNoLimit: string;
    minClipMs: string;
    maxClipMs: string;
    defaultClipMinMs: string;
    defaultClipMaxMs: string;
    defaultApprovedMax: string;
    maxApprovedMax: string;
    platformDailyBudget: string;
    minPickedModels: string;
    maxPickedModels: string;
    minVisionModels: string;
    minJudgeModels: string;
    maxActiveJobs: string;
    workerSlots: string;
    ffmpegThreads: string;
    maxSourceHeight: string;
    maxSourceMib: string;
    diskBudgetMib: string;
    minFreeDiskMib: string;
    sourceRetentionHours: string;
    resultRetentionHours: string;
    jobsOutliveResults: string;
    jobRetentionDays: string;
    jobMaxRunHours: string;
    youtubeDailyInsertCap: string;
    userDailyUploadCap: string;
    visionChain: string;
    textChain: string;
    speechChain: string;
    speechClipChain: string;
    chainAdd: string;
    chainRemove: string;
    noteLabel: string;
    save: string;
    invalidValues: string;
    conflict: string;
    rollbackLabel: string;
    rollback: string;
    youtubeTitle: string;
    clientId: string;
    clientSecret: string;
    secretSaved: string;
    secretKeep: string;
    secretRequired: string;
    redirectUri: string;
    copyRedirectUri: string;
    appEnabled: string;
    sourceFetchTitle: string;
    sourceFetchIntro: string;
    sourceFetchEnabled: string;
    sourceFetchEncryptionMissing: string;
    sourceFetchToken: string;
    sourceFetchTokenPlaceholder: string;
    sourceFetchTokenStoredPlaceholder: string;
    sourceFetchTokenHint: string;
    sourceFetchTokenRemove: string;
    sourceFetchTokenKeep: string;
    sourceFetchTokenRemoving: string;
    sourceFetchQuality: string;
    sourceFetchQualityHelp: string;
    sourceFetchQualityCap: string;
    sourceFetchQualityCapAny: string;
    sourceFetchQualityCapped: string;
    sourceFetchMaxAttempts: string;
    sourceFetchMaxCalls: string;
    sourceFetchTimeout: string;
    sourceFetchCallsToday: string;
    sourceFetchTest: string;
    sourceFetchTestHint: string;
    sourceFetchTestOk: string;
    sourceFetchTestNoToken: string;
    sourceFetchTestRejected: string;
    sourceFetchTestUnreachable: string;
    sourceFetchTestError: string;
    sourceFetchTestPlan: string;
    sourceFetchTestCredit: string;
    outOfRange: string;
    oneOf: string;
    notBelow: string;
    notAbove: string;
    freeOnlyZero: string;
    defaultPlanOff: string;
  };
  errors: Record<HighlightErrorMessage, string>;
};
