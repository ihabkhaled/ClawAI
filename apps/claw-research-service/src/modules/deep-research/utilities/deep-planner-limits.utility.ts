import type { CachedSettingsReader } from '@claw/shared-settings';

import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import { deepPlannerSettings as s } from '../../tunable-settings/settings/deep-planner.settings';
import type { DeepPlannerLimits } from '../types/deep-planner.types';

/** The limits as the registry holds them; a missing reader or a failing read serves the seeded defaults. */
export function readDeepPlannerLimits(reader?: CachedSettingsReader): DeepPlannerLimits {
  return {
    handoverEnabled: readResearchSetting(reader, s.handoverEnabled),
    plannerEnabled: readResearchSetting(reader, s.plannerEnabled),
    notesEnabled: readResearchSetting(reader, s.notesEnabled),
    maxSubQuestions: readResearchSetting(reader, s.planMaxSubQuestions),
    maxQueries: readResearchSetting(reader, s.planMaxQueries),
    maxQueryChars: readResearchSetting(reader, s.planMaxQueryChars),
    maxLanguages: readResearchSetting(reader, s.planMaxLanguages),
    maxCountries: readResearchSetting(reader, s.planMaxCountries),
    maxReplyChars: readResearchSetting(reader, s.planMaxReplyChars),
    planMaxOutputTokens: readResearchSetting(reader, s.planMaxOutputTokens),
    planCallTimeoutMs: readResearchSetting(reader, s.planCallTimeoutMs),
    catalogQueriesPerCountry: readResearchSetting(reader, s.catalogQueriesPerCountry),
    catalogQueriesMax: readResearchSetting(reader, s.catalogQueriesMax),
    notesPagesStandard: readResearchSetting(reader, s.notesPagesStandard),
    notesPagesLarge: readResearchSetting(reader, s.notesPagesLarge),
    notesPagesPerCall: readResearchSetting(reader, s.notesPagesPerCall),
    notesPageChars: readResearchSetting(reader, s.notesPageChars),
    notesNoteChars: readResearchSetting(reader, s.notesNoteChars),
    notesMaxOutputTokens: readResearchSetting(reader, s.notesMaxOutputTokens),
    notesCallTimeoutMs: readResearchSetting(reader, s.notesCallTimeoutMs),
    notesStageSeconds: readResearchSetting(reader, s.notesStageSeconds),
    notesTimeGraceSeconds: readResearchSetting(reader, s.notesTimeGraceSeconds),
    modelCallCapMicroUsd: readResearchSetting(reader, s.modelCallCapMicroUsd),
    gapMaxRounds: readResearchSetting(reader, s.gapMaxRounds),
    gapQueriesPerRound: readResearchSetting(reader, s.gapQueriesPerRound),
    gapSocialRounds: readResearchSetting(reader, s.gapSocialRounds),
    gapMinNotes: readResearchSetting(reader, s.gapMinNotes),
    minNewSitesPerRound: readResearchSetting(
      reader,
      researchSettingsRegistry.settings.minNewSitesPerRound,
    ),
    followUpSharePercent: readResearchSetting(reader, s.followUpSharePercent),
    copyOverlapPercent: readResearchSetting(reader, s.copyOverlapPercent),
    windowMinutes: readResearchSetting(reader, s.handoverWindowMinutes),
    maxWindowMinutes: readResearchSetting(reader, s.handoverMaxWindowMinutes),
    retryMinutes: readResearchSetting(reader, s.handoverRetryMinutes),
    publishMax: readResearchSetting(reader, s.handoverPublishMax),
    sweepSeconds: readResearchSetting(reader, s.handoverSweepSeconds),
    sweepBatch: readResearchSetting(reader, s.handoverSweepBatch),
    evidenceMaxSources: readResearchSetting(reader, s.evidenceMaxSources),
    evidenceExcerptChars: readResearchSetting(reader, s.evidenceExcerptChars),
    reportMaxChars: readResearchSetting(reader, s.reportMaxChars),
    reportReservePercent: readResearchSetting(reader, s.reportReservePercent),
    reportCallMinutes: readResearchSetting(reader, s.reportCallMinutes),
    reportBookingWaitMinutes: readResearchSetting(reader, s.reportBookingWaitMinutes),
    optionQueriesPerLanguage: readResearchSetting(reader, s.optionQueriesPerLanguage),
    optionQueriesPerRound: readResearchSetting(reader, s.optionQueriesPerRound),
  };
}

/** What a hand-built caller (a test, a path with no reader) runs with. */
export const DEFAULT_DEEP_PLANNER_LIMITS: Readonly<DeepPlannerLimits> = readDeepPlannerLimits();
