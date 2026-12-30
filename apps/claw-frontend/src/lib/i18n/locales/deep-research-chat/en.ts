import type { DeepResearchChatLocaleTranslation } from '@/types/deep-research-chat-i18n.types';

export const deepResearchChatEn: DeepResearchChatLocaleTranslation = {
  mode: {
    label: 'Deep research',
    tooltip: 'A long, cited report from many sources. It runs in the background.',
  },
  blocked: {
    planOff: 'Not on your plan',
    noCreditOrLimit: 'You have no credit or monthly limit',
    emailNotVerified: 'Verify your email first',
    accountTooNew: 'Available once your account is a day old',
    planUnreadable: 'Not available right now',
  },
  gate: {
    paidTitle: 'This one costs {price} from your credit',
    paidBody:
      'Your monthly Deep research jobs are used. This job is charged {price} to your credit, and only if it starts.',
    warnTitle: 'Before you start',
    warnBody: 'This job uses one of your monthly Deep research jobs.',
    noCreditTitle: 'You have no credit or monthly limit',
    noCreditBody:
      'You have used your monthly Deep research jobs and have no credit left. Add credit to run another.',
    blockedTitle: 'Deep research is not available',
    weakModel:
      'This model may be too small for a long report (small context window, small output limit or slow). A stronger model writes a fuller report.',
    allowanceShort:
      'Your remaining AI allowance may not cover the whole report. Choose a smaller report or another model, or try again later.',
    weakModelName: 'May write a short report: {model}',
    smallerReport: 'Write a smaller report',
    slowStreaming: 'This model streams slowly, so a long report will take a long time to write.',
    reportWords: 'The report will be about {words} words.',
    smallerReportWords: 'Write a smaller report (about {words} words)',
    useModel: 'Write it with {model}',
    topUp: 'Add credit',
    payAndStart: 'Pay {price} and start',
    startAnyway: 'Start anyway',
    smallOutput: 'This model has a small output limit, so the report may come out short.',
    unknownLimits: "This model's limits are not known, so the report may come out short.",
  },
  suggestion: {
    title: 'Run Deep research on this?',
    usesOne: 'It uses one of your monthly Deep research jobs.',
    run: 'Run Deep research',
  },
  card: {
    title: 'Deep research',
    queuePosition: 'Waiting in line: place {position}',
    counters: '{searches} searches, {pages} pages read, {sources} sources',
    canLeave: 'You can leave this page. We will notify you when it is done.',
    openPage: 'Open Deep research',
    cancelled: 'This job was cancelled.',
    failed: 'This job could not be finished.',
    loadFailed: 'Could not load progress.',
    missing: 'This job is no longer available.',
    stopWriting: 'Stop writing',
    stopHint: 'Finished sections are kept and the report is marked partial.',
    stopFailed: 'Could not stop the report.',
    sections: '{done} of {total} sections written',
  },
  stage: {
    planning: 'Planning the questions',
    searching: 'Searching',
    reading: 'Reading pages',
    notes: 'Taking notes',
    gaps: 'Filling gaps',
    writing: 'Writing the report',
    done: 'Done',
  },
  cancel: {
    button: 'Cancel',
    title: 'Cancel this job?',
    body: 'The job stops now. If it has already searched, cancelling does not undo the charge: a paid job is charged and an included job is counted. We do not compensate for a job you choose to stop. If it has not searched yet, nothing is used.',
    confirm: 'Cancel job',
    keep: 'Keep running',
    failed: 'Could not cancel the job.',
  },
  report: {
    title: 'Deep research report',
    partial: 'This report is shorter than planned. It keeps the sources that were found.',
    coverage:
      'Searched {searches} times, saw {links} links, read {pages} pages ({notOpened} could not be opened). Languages: {languages}.',
    coverageReplaced:
      '{replaced} of the pages read were read another way: a feed, an open API, a reading service or an archive copy.',
    notOpened: 'Could not be opened',
    sourcesOnly:
      'No model could write the report. The sources that were collected are below. This job was not counted and you were not charged.',
    noLanguages: 'not recorded',
    summarize: 'Summarize',
    sources: 'Sources ({count})',
    showAll: 'Show all {count}',
    summaryFailed: 'Could not write the summary.',
  },
  ownership: {
    state: 'State-run',
    mainstream: 'Mainstream',
    independent: 'Independent',
    unknown: 'Not labelled',
  },
  route: {
    live: 'Read live',
    feed: 'From a feed',
    api: 'From an open API',
    vendor: 'Through a reading service',
    archive: 'From an archive copy',
    snippet: 'Snippet only',
  },
  errors: {
    disclosureConsent:
      'This question holds sensitive details. Send it again and confirm that they may be sent.',
    disclosureCredential: 'This question holds a password or key. Remove it and send again.',
    consentRequired:
      'The price or your monthly count changed. Choose Deep research and send again.',
    refused: 'Deep research could not start this job.',
    unavailable:
      'We could not confirm whether the job started. Press again: the same request is never charged twice.',
    modelRequired: 'Pick a model to write the report, then send again.',
    modelNotAllowed: 'This model is not available to you for Deep research.',
    allowanceTooSmall:
      'Your remaining AI allowance is too small to write a report. Choose another model or try later.',
    writerAllowanceExhausted:
      'Your AI allowance for this model is used up, so the report could not be written. Choose an included model, add credit or wait for your limit to reset. Nothing was spent.',
    notAvailableHere: 'Deep research can only be started from a normal chat message.',
    rerunNotSupported:
      'A Deep research message cannot be regenerated or edited. Send a new message instead.',
    reportNotFinished: 'The report is not finished yet.',
    admissionUnavailable:
      'Deep research could not check your plan. Nothing was charged. Try again in a moment.',
    requestKeyTaken:
      'This request was already used for another job. Send it again as a new message.',
  },
  summarizePrompt: 'Summarize the Deep research report above in a short version.',
};
