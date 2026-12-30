/** Words of Deep research in the chat. One shape for all 13 languages. */
export type DeepResearchChatLocaleTranslation = {
  mode: {
    label: string;
    tooltip: string;
  };
  blocked: {
    planOff: string;
    noCreditOrLimit: string;
    emailNotVerified: string;
    accountTooNew: string;
    planUnreadable: string;
  };
  gate: {
    paidTitle: string;
    paidBody: string;
    warnTitle: string;
    warnBody: string;
    noCreditTitle: string;
    noCreditBody: string;
    blockedTitle: string;
    weakModel: string;
    allowanceShort: string;
    smallerReport: string;
    slowStreaming: string;
    reportWords: string;
    smallerReportWords: string;
    useModel: string;
    topUp: string;
    payAndStart: string;
    startAnyway: string;
    smallOutput: string;
    unknownLimits: string;
    /** Names a model that may write a short report, on a surface that runs several: `{model}`. */
    weakModelName: string;
  };
  suggestion: {
    title: string;
    usesOne: string;
    run: string;
  };
  card: {
    title: string;
    queuePosition: string;
    counters: string;
    canLeave: string;
    openPage: string;
    cancelled: string;
    failed: string;
    loadFailed: string;
    missing: string;
    stopWriting: string;
    stopHint: string;
    stopFailed: string;
    sections: string;
  };
  stage: {
    planning: string;
    searching: string;
    reading: string;
    notes: string;
    gaps: string;
    writing: string;
    done: string;
  };
  cancel: {
    button: string;
    title: string;
    body: string;
    confirm: string;
    keep: string;
    failed: string;
  };
  report: {
    title: string;
    partial: string;
    coverage: string;
    coverageReplaced: string;
    notOpened: string;
    sourcesOnly: string;
    noLanguages: string;
    summarize: string;
    sources: string;
    showAll: string;
    summaryFailed: string;
  };
  ownership: {
    state: string;
    mainstream: string;
    independent: string;
    unknown: string;
  };
  route: {
    live: string;
    feed: string;
    api: string;
    vendor: string;
    archive: string;
    snippet: string;
  };
  errors: {
    consentRequired: string;
    disclosureConsent: string;
    disclosureCredential: string;
    refused: string;
    unavailable: string;
    modelRequired: string;
    modelNotAllowed: string;
    allowanceTooSmall: string;
    writerAllowanceExhausted: string;
    notAvailableHere: string;
    rerunNotSupported: string;
    reportNotFinished: string;
    admissionUnavailable: string;
    requestKeyTaken: string;
  };
  summarizePrompt: string;
};
