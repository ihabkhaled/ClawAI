import {
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  validateValue,
} from '@claw/shared-settings';

import { chatSettingsRegistry } from '../chat.settings';

describe('chat settings registry', () => {
  const { settings } = chatSettingsRegistry;

  // The behaviour must not change on deploy: every default is the number the code used before.
  it.each([
    // MAX_CONCURRENT_GENERATIONS_PER_USER env default (GENERATION_CONCURRENCY_MAX_PER_USER_DEFAULT) = 10
    ['generationConcurrencyMaxPerUser', 10],
    // GENERATION_CONCURRENCY_SLOT_TTL_MS = 600_000
    ['generationConcurrencySlotTtlMs', 600_000],
    // MODEL_TOOL_MAX_WEB_SEARCHES_PER_ANSWER = 4
    ['webSearchesPerAnswer', 4],
    // MODEL_TOOL_MAX_WEB_FETCHES_PER_ANSWER = 8
    ['webFetchesPerAnswer', 8],
    // MEDIA_TOOL_TURN_BUDGET = 3
    ['mediaToolTurnBudget', 3],
    // MAX_TEMPLATES_PER_USER = 200
    ['maxPromptTemplatesPerUser', 200],
    // RUNTIME_V2_TRANSIENT_PROVIDER_RETRIES = 3
    ['runtimeV2TransientProviderRetries', 3],
    // RUNTIME_V2_EMPTY_RESPONSE_RETRIES = 2
    ['runtimeV2EmptyResponseRetries', 2],
    // New in ADR-330: the optional workspace context of a Runtime V2 run start, 256 KB
    ['runtimeV2WorkspaceContextMaxBytes', 262_144],
    // New in ADR-325: other chats used to take 15% of the window on every agent step
    ['agentOtherChatsMaxTokens', 1_500],
    // Coding-agent steps used to read 20 rows, about 9 tool calls
    ['agentToolResultMaxChars', 16_384],
    ['agentRequestHelperEnabled', true],
    ['agentRequestHelperMaxInputChars', 4_000],
    ['agentRequestHelperTimeoutMs', 4_000],
    ['agentToolResultsWindowPercent', 40],
    ['agentToolResultsMaxTokens', 40_000],
    ['agentHistoryMessages', 60],
    ['agentPreviewFlushMs', 700],
    ['agentPreviewMaxEventsPerRun', 150],
    // MODEL_RESEARCH_MAX_SEARCHES_PER_RUN = 4
    ['modelResearchSearchesPerRun', 4],
    // PLUGIN_DEFAULT_MAX_CALLS_PER_TURN = 6
    ['pluginCallsPerTurn', 6],
    // PLUGIN_CALL_CORRECTIONS_MAX = 2
    ['pluginCallCorrectionsPerTurn', 2],
    ['platformToolsPerTurn', 40],
    ['platformCandidatesCacheSeconds', 30],
    ['platformConnectMaxWaitMinutes', 12],
    // PLUGIN_CONSENT_MAX_WAIT_MS = 150_000
    ['pluginApprovalMaxWaitSeconds', 150],
    ['platformPausesPerUser', 3],
    ['platformPausesPerReplica', 20],
    // MEDIA_TOOL_MAX_CALLS_PER_ANSWER = 2
    ['mediaToolCallsPerAnswer', 2],
    // RESEARCH_PLANNER_DEFAULT_MAX_PAGES = 12
    ['researchPlannerMaxPages', 12],
    // RESEARCH_MAX_ROUNDS = 3
    ['researchMaxRounds', 3],
    // RESEARCH_ROUNDS_BUDGET_MS = 60_000
    ['researchRoundsBudgetMs', 60_000],
    // PROVIDER_BREAKER_OPEN_MS = 600_000
    ['providerBreakerOpenMs', 600_000],
    // Settle retry (packages/shared-entitlements): the package's own seeded numbers
    ['paygFinalizeRetryBaseDelayMs', 2_000],
    ['paygFinalizeRetryMaxDelayMs', 300_000],
    ['paygFinalizeRetryMaxPending', 5_000],
    ['paygFinalizeReplayIntervalMs', 60_000],
    ['paygFinalizeReplayBatchSize', 50],
    // Deep research (ADR-307) seeded defaults
    ['deepResearchSuggestEnabled', true],
    ['deepResearchReportWords', 4000],
    ['deepResearchReportWordsLarge', 6000],
    ['deepResearchReducedReportWords', 1000],
    ['deepResearchWarnSlowTokensPerSecond', 20],
    ['deepResearchSpeedSamples', 30],
    ['deepResearchSpeedCacheMs', 600_000],
    ['deepResearchSummaryWords', 300],
    ['deepResearchEvidenceWindowPercent', 60],
    ['deepResearchSectionOutputTokens', 6000],
    // Raised from 1: a release must not end a paid report (RESEARCH-BUGS).
    ['deepResearchSectionRetries', 3],
    ['deepResearchSectionRetryDelayMs', 30_000],
    ['deepResearchDeliveryHoldMs', 600_000],
    ['deepResearchWarnSmallContextTokens', 32000],
    ['deepResearchWarnSmallOutputTokens', 4096],
    ['deepResearchEstimatedSections', 8],
    ['deepResearchEstimatedEvidenceTokens', 20000],
    ['deepResearchStartTimeoutMs', 15000],
    ['deepResearchWriterLockTtlMs', 120000],
    ['deepResearchBusyRetryDelayMs', 30000],
    ['deepResearchBusyRetries', 8],
    ['deepResearchMaxSourcesPerSection', 30],
    ['deepResearchExcerptChars', 1500],
    ['deepResearchFollowUpEvidenceTokens', 12000],
    ['deepResearchDoneMarkerTtlMs', 604_800_000],
    ['deepResearchWriterListCacheMs', 60_000],
    ['archiveOperationTimeoutMs', 290_000],
    ['archiveStateTimeoutMs', 10_000],
    ['archiveIngestionPollMs', 1_000],
    ['archiveIngestionWaitMs', 120_000],
    ['archiveLookupMaxFiles', 10],
    ['archiveHistoryMessages', 6],
    ['archivePlannerMinOutputTokens', 120],
    ['linkFileTimeoutMs', 90_000],
    ['linkFilePlannerMinOutputTokens', 200],
    ['linkFileFallbackMaxChars', 80],
    ['linkFileFallbackMaxWords', 1],
    ['writerFormatTargetMaxWords', 5],
    ['linkFileFollowUpMaxChars', 160],
    ['linkFileContextTurns', 6],
    ['linkFileContextTurnMaxChars', 200],
    ['fileTurnMaxItems', 12],
    ['fileTurnMaxWaitMs', 540_000],
    ['fileRepeatMaxWaitMs', 300_000],
    ['surfaceFileReadWaitMs', 4_000],
    ['platformMediaTimeoutMs', 200_000],
    ['platformMediaMaxFiles', 4],
    ['fileEditPlanMaxChars', 20_000],
    ['fileEditPlanMinOutputTokens', 1_500],
    ['projectWriterMaxRounds', 6],
    ['vendorToolsEnabled', true],
    ['vendorToolsFreePlanEnabled', false],
    ['effortEnabled', false],
    ['lowestEffortByDefault', true],
    ['grokThinkingHoldTokens', 8_192],
    ['richAnswersChartsEnabled', false],
    ['vendorWebSearchEnabled', true],
    ['vendorCodeExecutionEnabled', true],
    ['vendorWebSearchesPerAnswer', 3],
    ['vendorCodeRunsPerAnswer', 2],
    ['vendorToolResultTokensPerUse', 6_000],
    ['vendorToolMaxSources', 8],
    ['vendorWebFetchMaxContentTokens', 10_000],
    // Lost video stories: the seeded numbers
    ['videoStoryRefundsPerHour', 3],
    ['videoStoryRefundMaxAttempts', 20],
    ['videoStoryRefundAbandonedAfterMs', 900_000],
    ['videoStoryRefundRetryIntervalMs', 60_000],
  ] as const)('%s defaults to the value the old constant had', (name, expected) => {
    expect(settings[name].default).toBe(expected);
  });

  it.each([
    ['generationConcurrencyMaxPerUser', 1, 50, 1, 'calls'],
    ['generationConcurrencySlotTtlMs', 60_000, 1_800_000, 60_000, 'ms'],
    ['webSearchesPerAnswer', 1, 20, 1, 'searches'],
    ['webFetchesPerAnswer', 1, 30, 1, 'pages'],
    ['mediaToolTurnBudget', 1, 10, 1, 'generations'],
    ['maxPromptTemplatesPerUser', 10, 2000, 10, 'prompts'],
    ['runtimeV2TransientProviderRetries', 0, 6, 1, 'retries'],
    ['runtimeV2EmptyResponseRetries', 0, 2, 1, 'retries'],
    ['runtimeV2WorkspaceContextMaxBytes', 1_024, 1_048_576, 1_024, 'bytes'],
    ['agentOtherChatsMaxTokens', 0, 20_000, 100, 'tokens'],
    ['agentToolResultMaxChars', 4_096, 65_536, 1_024, 'characters'],
    ['agentRequestHelperMaxInputChars', 500, 20_000, 500, 'characters'],
    ['agentRequestHelperTimeoutMs', 1_000, 15_000, 500, 'ms'],
    ['agentToolResultsWindowPercent', 5, 70, 5, 'percent'],
    ['agentToolResultsMaxTokens', 2_000, 64_000, 1_000, 'tokens'],
    ['agentHistoryMessages', 20, 200, 10, 'messages'],
    ['agentPreviewFlushMs', 250, 5_000, 50, 'ms'],
    ['agentPreviewMaxEventsPerRun', 10, 400, 10, 'events'],
    ['modelResearchSearchesPerRun', 0, 20, 1, 'searches'],
    ['pluginCallsPerTurn', 1, 20, 1, 'calls'],
    ['pluginCallCorrectionsPerTurn', 0, 5, 1, 'retries'],
    ['platformToolsPerTurn', 1, 64, 1, 'tools'],
    ['platformCandidatesCacheSeconds', 0, 300, 5, 'seconds'],
    ['platformConnectMaxWaitMinutes', 1, 65, 1, 'minutes'],
    ['pluginApprovalMaxWaitSeconds', 15, 150, 5, 'seconds'],
    ['platformPausesPerUser', 1, 20, 1, 'pauses'],
    ['platformPausesPerReplica', 1, 45, 1, 'pauses'],
    ['mediaToolCallsPerAnswer', 0, 10, 1, 'calls'],
    ['researchPlannerMaxPages', 1, 200, 1, 'pages'],
    ['researchMaxRounds', 1, 5, 1, 'rounds'],
    ['researchRoundsBudgetMs', 30_000, 180_000, 5_000, 'ms'],
    ['archiveOperationTimeoutMs', 60_000, 290_000, 10_000, 'ms'],
    ['archiveStateTimeoutMs', 1_000, 60_000, 1_000, 'ms'],
    ['archiveIngestionPollMs', 250, 10_000, 250, 'ms'],
    ['archiveIngestionWaitMs', 10_000, 600_000, 10_000, 'ms'],
    ['archiveLookupMaxFiles', 1, 50, 1, 'count'],
    ['archiveHistoryMessages', 1, 20, 1, 'count'],
    ['archivePlannerMinOutputTokens', 60, 2_000, 20, 'tokens'],
    ['linkFileTimeoutMs', 10_000, 290_000, 10_000, 'ms'],
    ['linkFilePlannerMinOutputTokens', 60, 2_000, 20, 'tokens'],
    ['linkFileFallbackMaxChars', 0, 400, 10, 'characters'],
    ['linkFileFallbackMaxWords', 0, 5, 1, 'count'],
    ['writerFormatTargetMaxWords', 1, 20, 1, 'count'],
    ['linkFileFollowUpMaxChars', 0, 1_000, 10, 'characters'],
    ['linkFileContextTurns', 0, 20, 1, 'count'],
    ['linkFileContextTurnMaxChars', 40, 1_000, 20, 'characters'],
    ['fileTurnMaxItems', 1, 60, 1, 'count'],
    ['fileTurnMaxWaitMs', 30_000, 590_000, 10_000, 'ms'],
    ['fileRepeatMaxWaitMs', 10_000, 590_000, 10_000, 'ms'],
    ['surfaceFileReadWaitMs', 1_000, 25_000, 1_000, 'ms'],
    ['platformMediaTimeoutMs', 30_000, 290_000, 10_000, 'ms'],
    ['platformMediaMaxFiles', 1, 10, 1, 'count'],
    ['fileEditPlanMaxChars', 1_000, 200_000, 1_000, 'characters'],
    ['fileEditPlanMinOutputTokens', 200, 8_000, 100, 'tokens'],
    ['projectWriterMaxRounds', 1, 20, 1, 'count'],
    ['vendorWebSearchesPerAnswer', 1, 20, 1, 'searches'],
    ['vendorCodeRunsPerAnswer', 1, 10, 1, 'runs'],
    ['vendorToolResultTokensPerUse', 500, 30_000, 500, 'tokens'],
    ['vendorToolMaxSources', 1, 20, 1, 'sources'],
    ['vendorWebFetchMaxContentTokens', 1_000, 50_000, 1_000, 'tokens'],
    ['videoStoryRefundsPerHour', 0, 100, 1, 'stories'],
    ['videoStoryRefundMaxAttempts', 1, 100, 1, 'tries'],
    ['videoStoryRefundRetryIntervalMs', 5_000, 3_600_000, undefined, 'ms'],
    ['providerBreakerOpenMs', 60_000, 3_600_000, 60_000, 'ms'],
    ['questionsMaxQuestions', 1, 30, undefined, 'count'],
    ['questionsMaxOptions', 2, 10, undefined, 'count'],
    ['questionsOtherMaxChars', 100, 10_000, undefined, 'characters'],
    ['deepResearchReportWords', 2000, 6000, 500, 'count'],
    ['deepResearchReportWordsLarge', 2000, 6000, 500, 'count'],
    ['deepResearchReducedReportWords', 300, 2000, 100, 'count'],
    ['deepResearchWarnSlowTokensPerSecond', 1, 200, 1, 'count'],
    ['deepResearchSpeedSamples', 5, 200, 5, 'count'],
    ['deepResearchSpeedCacheMs', 60_000, 3_600_000, 60_000, 'ms'],
  ] as const)('%s is bounded %i to %i in steps of %i (%s)', (name, min, max, step, unit) => {
    expect([settings[name].min, settings[name].max, settings[name].step]).toEqual([min, max, step]);
    expect(settings[name].unit).toBe(unit);
  });

  // fetch gives up on the response headers after 300 s, whatever the caller's own timer says.
  it('offers no archive or platform wait the HTTP client cannot keep', () => {
    expect(settings.archiveOperationTimeoutMs.max).toBeLessThan(300_000);
    expect(settings.platformMediaTimeoutMs.max).toBeLessThan(300_000);
  });

  it('keeps every key under the chat scope with a unit, description, group and appliesAt', () => {
    expect(chatSettingsRegistry.scope).toBe('chat');
    expect(chatSettingsRegistry.definitions).toHaveLength(117);
    for (const definition of chatSettingsRegistry.definitions) {
      expect(definition.key.startsWith('chat.')).toBe(true);
      expect(definition.description.length).toBeGreaterThan(20);
      expect(definition.unit.length).toBeGreaterThan(0);
      expect(definition.group.length).toBeGreaterThan(0);
      expect(Object.values(SettingAppliesAt)).toContain(definition.appliesAt);
    }
  });

  // None of these may refuse a turn when the registry cannot be read: a chat that stops because the settings
  // table blinked is a worse outage than any of the numbers it guards.
  it('fails every key to its default', () => {
    for (const definition of chatSettingsRegistry.definitions) {
      expect(definition.failMode).toBe(SettingFailMode.Default);
    }
  });

  it('marks the per-user generation cap dangerous, the eleven abuse and cost bounds caution, the prompt cap harmless', () => {
    expect(settings.generationConcurrencyMaxPerUser.danger).toBe(SettingDanger.Dangerous);
    for (const name of [
      'generationConcurrencySlotTtlMs',
      'webSearchesPerAnswer',
      'webFetchesPerAnswer',
      'mediaToolTurnBudget',
      'runtimeV2TransientProviderRetries',
      'runtimeV2EmptyResponseRetries',
      'runtimeV2WorkspaceContextMaxBytes',
      'modelResearchSearchesPerRun',
      'pluginCallsPerTurn',
      'mediaToolCallsPerAnswer',
      'researchPlannerMaxPages',
      'researchMaxRounds',
      'researchRoundsBudgetMs',
      'providerBreakerOpenMs',
    ] as const) {
      expect(settings[name].danger).toBe(SettingDanger.Caution);
    }
    expect(settings.maxPromptTemplatesPerUser.danger).toBe(SettingDanger.None);
  });

  it('applies the per-call keys live and the per-answer and per-run keys on the next run', () => {
    for (const name of [
      'generationConcurrencyMaxPerUser',
      'generationConcurrencySlotTtlMs',
      'maxPromptTemplatesPerUser',
      'modelResearchSearchesPerRun',
      'pluginCallsPerTurn',
      'mediaToolCallsPerAnswer',
      'researchPlannerMaxPages',
      'providerBreakerOpenMs',
    ] as const) {
      expect(settings[name].appliesAt).toBe(SettingAppliesAt.Live);
    }
    for (const name of [
      'webSearchesPerAnswer',
      'webFetchesPerAnswer',
      'mediaToolTurnBudget',
      'runtimeV2TransientProviderRetries',
      'runtimeV2EmptyResponseRetries',
      'runtimeV2WorkspaceContextMaxBytes',
      'researchMaxRounds',
      'researchRoundsBudgetMs',
    ] as const) {
      expect(settings[name].appliesAt).toBe(SettingAppliesAt.NextRun);
    }
  });

  it('keeps every default inside its own bounds', () => {
    for (const definition of chatSettingsRegistry.definitions) {
      expect(validateValue(definition, definition.default).ok).toBe(true);
    }
  });

  it('accepts both bounds of every key and refuses one step outside them, never clamping', () => {
    for (const definition of Object.values(settings)) {
      const { min, max } = definition;
      // An on/off key has no bounds to test.
      if (min === undefined || max === undefined) {
        continue;
      }
      const step = definition.step ?? 1;
      expect(validateValue(definition, min).ok).toBe(true);
      expect(validateValue(definition, max).ok).toBe(true);
      expect(validateValue(definition, min - step).ok).toBe(false);
      expect(validateValue(definition, max + step).ok).toBe(false);
    }
  });

  it.each([
    ['generationConcurrencyMaxPerUser', 0],
    ['generationConcurrencyMaxPerUser', 51],
    ['generationConcurrencySlotTtlMs', 59_999],
    ['generationConcurrencySlotTtlMs', 1_800_001],
    ['webSearchesPerAnswer', 21],
    ['webFetchesPerAnswer', 31],
    ['mediaToolTurnBudget', 11],
    ['maxPromptTemplatesPerUser', 9],
    ['maxPromptTemplatesPerUser', 2001],
    ['runtimeV2TransientProviderRetries', 7],
    ['runtimeV2TransientProviderRetries', -1],
    ['runtimeV2EmptyResponseRetries', 3],
    ['runtimeV2WorkspaceContextMaxBytes', 1_023],
    ['runtimeV2WorkspaceContextMaxBytes', 1_048_577],
    ['modelResearchSearchesPerRun', -1],
    ['modelResearchSearchesPerRun', 21],
    ['pluginCallsPerTurn', 0],
    ['pluginCallsPerTurn', 21],
    ['pluginCallCorrectionsPerTurn', -1],
    ['pluginCallCorrectionsPerTurn', 6],
    ['platformToolsPerTurn', 0],
    ['platformToolsPerTurn', 65],
    ['platformCandidatesCacheSeconds', 301],
    ['platformConnectMaxWaitMinutes', 0],
    ['platformConnectMaxWaitMinutes', 66],
    ['pluginApprovalMaxWaitSeconds', 14],
    ['pluginApprovalMaxWaitSeconds', 151],
    ['platformPausesPerUser', 0],
    ['platformPausesPerUser', 21],
    ['platformPausesPerReplica', 0],
    ['platformPausesPerReplica', 46],
    ['mediaToolCallsPerAnswer', 11],
    ['researchPlannerMaxPages', 0],
    ['researchPlannerMaxPages', 201],
    ['researchMaxRounds', 0],
    ['researchMaxRounds', 6],
    ['researchRoundsBudgetMs', 29_999],
    ['researchRoundsBudgetMs', 180_001],
    ['providerBreakerOpenMs', 59_999],
    ['providerBreakerOpenMs', 3_600_001],
  ] as const)('refuses %s = %i', (name, value) => {
    expect(validateValue(settings[name], value).ok).toBe(false);
  });

  it('holds no key outside the keys a production reader exists for', () => {
    expect([...chatSettingsRegistry.keys()].sort()).toEqual([
      'chat.agentHistoryMessages',
      'chat.agentOtherChatsMaxTokens',
      'chat.agentPreviewEnabled',
      'chat.agentPreviewFlushMs',
      'chat.agentPreviewMaxEventsPerRun',
      'chat.agentRequestHelperEnabled',
      'chat.agentRequestHelperMaxInputChars',
      'chat.agentRequestHelperTimeoutMs',
      'chat.agentToolResultMaxChars',
      'chat.agentToolResultsMaxTokens',
      'chat.agentToolResultsWindowPercent',
      'chat.answerPictures.callTimeoutMs',
      'chat.answerPictures.enabled',
      'chat.answerPictures.maxCards',
      'chat.answerPictures.maxChecked',
      'chat.answerPictures.windowMinutes',
      'chat.answerPictures.workMaxSeconds',
      'chat.archiveHistoryMessages',
      'chat.archiveIngestionPollMs',
      'chat.archiveIngestionWaitMs',
      'chat.archiveLookupMaxFiles',
      'chat.archiveOperationTimeoutMs',
      'chat.archivePlannerMinOutputTokens',
      'chat.archiveStateTimeoutMs',
      'chat.deepResearchBusyRetries',
      'chat.deepResearchBusyRetryDelayMs',
      'chat.deepResearchDeliveryHoldMs',
      'chat.deepResearchDoneMarkerTtlMs',
      'chat.deepResearchEstimatedEvidenceTokens',
      'chat.deepResearchEstimatedSections',
      'chat.deepResearchEvidenceWindowPercent',
      'chat.deepResearchExcerptChars',
      'chat.deepResearchFollowUpEvidenceTokens',
      'chat.deepResearchMaxSourcesPerSection',
      'chat.deepResearchReducedReportWords',
      'chat.deepResearchReportWords',
      'chat.deepResearchReportWordsLarge',
      'chat.deepResearchSectionOutputTokens',
      'chat.deepResearchSectionRetries',
      'chat.deepResearchSectionRetryDelayMs',
      'chat.deepResearchSpeedCacheMs',
      'chat.deepResearchSpeedSamples',
      'chat.deepResearchStartTimeoutMs',
      'chat.deepResearchSuggestEnabled',
      'chat.deepResearchSummaryWords',
      'chat.deepResearchWarnSlowTokensPerSecond',
      'chat.deepResearchWarnSmallContextTokens',
      'chat.deepResearchWarnSmallOutputTokens',
      'chat.deepResearchWriterListCacheMs',
      'chat.deepResearchWriterLockTtlMs',
      'chat.effortEnabled',
      'chat.fileEditPlanMaxChars',
      'chat.fileEditPlanMinOutputTokens',
      'chat.fileRepeatMaxWaitMs',
      'chat.fileTurnMaxItems',
      'chat.fileTurnMaxWaitMs',
      'chat.generationConcurrencyMaxPerUser',
      'chat.generationConcurrencySlotTtlMs',
      'chat.grokThinkingHoldTokens',
      'chat.linkFileContextTurnMaxChars',
      'chat.linkFileContextTurns',
      'chat.linkFileFallbackMaxChars',
      'chat.linkFileFallbackMaxWords',
      'chat.linkFileFollowUpMaxChars',
      'chat.linkFilePlannerMinOutputTokens',
      'chat.linkFileTimeoutMs',
      'chat.lowestEffortByDefault',
      'chat.maxPromptTemplatesPerUser',
      'chat.mediaToolCallsPerAnswer',
      'chat.mediaToolTurnBudget',
      'chat.modelResearchSearchesPerRun',
      'chat.paygFinalizeReplayBatchSize',
      'chat.paygFinalizeReplayIntervalMs',
      'chat.paygFinalizeRetryBaseDelayMs',
      'chat.paygFinalizeRetryMaxDelayMs',
      'chat.paygFinalizeRetryMaxPending',
      'chat.platformCandidatesCacheSeconds',
      'chat.platformConnectMaxWaitMinutes',
      'chat.platformMediaMaxFiles',
      'chat.platformMediaTimeoutMs',
      'chat.platformPausesPerReplica',
      'chat.platformPausesPerUser',
      'chat.platformToolsPerTurn',
      'chat.pluginApprovalMaxWaitSeconds',
      'chat.pluginCallCorrectionsPerTurn',
      'chat.pluginCallsPerTurn',
      'chat.projectWriterMaxRounds',
      'chat.providerBreakerOpenMs',
      'chat.questionsEnabled',
      'chat.questionsMaxOptions',
      'chat.questionsMaxQuestions',
      'chat.questionsOtherMaxChars',
      'chat.replyChoiceEnabled',
      'chat.researchMaxRounds',
      'chat.researchPlannerMaxPages',
      'chat.researchRoundsBudgetMs',
      'chat.richAnswersChartsEnabled',
      'chat.runtimeV2EmptyResponseRetries',
      'chat.runtimeV2TransientProviderRetries',
      'chat.runtimeV2WorkspaceContextMaxBytes',
      'chat.surfaceFileReadWaitMs',
      'chat.vendorCodeExecutionEnabled',
      'chat.vendorCodeRunsPerAnswer',
      'chat.vendorToolMaxSources',
      'chat.vendorToolResultTokensPerUse',
      'chat.vendorToolsEnabled',
      'chat.vendorToolsFreePlanEnabled',
      'chat.vendorWebFetchMaxContentTokens',
      'chat.vendorWebSearchEnabled',
      'chat.vendorWebSearchesPerAnswer',
      'chat.videoStoryRefundAbandonedAfterMs',
      'chat.videoStoryRefundMaxAttempts',
      'chat.videoStoryRefundRetryIntervalMs',
      'chat.videoStoryRefundsPerHour',
      'chat.webFetchesPerAnswer',
      'chat.webSearchesPerAnswer',
      'chat.writerFormatTargetMaxWords',
    ]);
  });
});
