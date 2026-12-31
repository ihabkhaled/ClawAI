import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';
import { DEEP_RESEARCH_REPORT_CHARS_CEILING } from '@claw/shared-types';

const GROUP = 'Deep research planner and notes';

/** One whole-number setting; every key falls back to its default, so a blink of the table never stops a job. */
function plannerSetting(input: {
  key: string;
  default: number;
  min: number;
  max: number;
  unit: string;
  description: string;
  danger?: SettingDanger;
}): ReturnType<typeof defineSetting<SettingType.Int>> {
  return defineSetting({
    key: input.key,
    type: SettingType.Int,
    default: input.default,
    min: input.min,
    max: input.max,
    step: 1,
    unit: input.unit,
    description: input.description,
    group: GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: input.danger ?? SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

/**
 * The numbers of the planner, notes and gap steps and of the report hand-over (ADR-307, rule 76). The two model roles
 * (planner, notes) are picked in Smart Router admin, Assistant models; an empty role skips its step. Every model call
 * is also held inside the job's own money cap and the platform's daily model limit.
 */
export const deepPlannerSettings = {
  handoverEnabled: defineSetting({
    key: 'research.deepHandover.enabled',
    type: SettingType.Bool,
    default: true,
    unit: '',
    description:
      'When on, a finished job waits for chat-service to write its report from the sources and notes (the job is Writing). When off, a finished job simply ends Completed with its sources and notes, as before. Chat-service writes the reports, so this is on by default; if the writer breaks, turn it off and no job waits for it.',
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  }),
  plannerEnabled: defineSetting({
    key: 'research.deepPlanner.enabled',
    type: SettingType.Bool,
    default: true,
    unit: '',
    description:
      'When on, a platform model plans each deep research job (sub-questions and search queries) and the same model adds queries in the gap step. When off, no planner call is made and the code writes the queries, as before. It costs money per job, inside the job money cap.',
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  notesEnabled: defineSetting({
    key: 'research.deepNotes.enabled',
    type: SettingType.Bool,
    default: true,
    unit: '',
    description:
      'When on, a platform model writes a short note for each page a deep research job reads. When off, no notes call is made and pages stay plain sources. It costs money per job, inside the job money cap.',
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  planMaxSubQuestions: plannerSetting({
    key: 'research.deepPlanner.maxSubQuestions',
    default: 8,
    min: 1,
    max: 20,
    unit: 'questions',
    description:
      'Most sub-questions the planner model may split a topic into. Extra ones in its answer are dropped.',
  }),
  planMaxQueries: plannerSetting({
    key: 'research.deepPlanner.maxQueries',
    default: 24,
    min: 1,
    max: 100,
    unit: 'queries',
    description:
      'Most search queries kept from the planner model answer. Code checks each query and drops the rest. The job search limit still applies on top.',
  }),
  planMaxQueryChars: plannerSetting({
    key: 'research.deepPlanner.maxQueryChars',
    default: 160,
    min: 20,
    max: 400,
    unit: 'characters',
    description: 'Longest query the planner may propose. A longer one is dropped, never cut.',
  }),
  planMaxLanguages: plannerSetting({
    key: 'research.deepPlanner.maxLanguages',
    default: 6,
    min: 1,
    max: 13,
    unit: 'languages',
    description: 'Most languages one job searches in (the language of the question counts).',
  }),
  planMaxCountries: plannerSetting({
    key: 'research.deepPlanner.maxCountries',
    default: 6,
    min: 0,
    max: 20,
    unit: 'countries',
    description:
      'Most countries a job treats as involved. Their catalogue outlets add site searches. 0 turns country searches off.',
  }),
  planMaxReplyChars: plannerSetting({
    key: 'research.deepPlanner.maxReplyChars',
    default: 20_000,
    min: 2000,
    max: 100_000,
    unit: 'characters',
    description:
      'A planner answer longer than this is thrown away without being read, and the job uses the queries the code writes itself.',
  }),
  planMaxOutputTokens: plannerSetting({
    key: 'research.deepPlanner.maxOutputTokens',
    default: 2000,
    min: 200,
    max: 8000,
    unit: 'tokens',
    description:
      'Output limit of the one planner call. It is part of the worst case held for the call.',
  }),
  planCallTimeoutMs: plannerSetting({
    key: 'research.deepPlanner.callTimeoutMs',
    default: 30_000,
    min: 3000,
    max: 120_000,
    unit: 'ms',
    description:
      'How long the planner call may take. A slow answer is dropped and the job uses the queries the code writes itself.',
  }),
  catalogQueriesPerCountry: plannerSetting({
    key: 'research.deepPlanner.catalogQueriesPerCountry',
    default: 3,
    min: 0,
    max: 10,
    unit: 'queries',
    description:
      'Site searches added per involved country from the source catalogue, independent outlets first. 0 adds none.',
  }),
  catalogQueriesMax: plannerSetting({
    key: 'research.deepPlanner.catalogQueriesMax',
    default: 12,
    min: 0,
    max: 60,
    unit: 'queries',
    description: 'Most catalogue site searches added to one job over all its countries.',
  }),
  notesPagesStandard: plannerSetting({
    key: 'research.deepNotes.pagesStandard',
    default: 160,
    min: 10,
    max: 400,
    unit: 'pages',
    description:
      'Pages of a Standard job that are studied (a note each). The free relevance filter picks them; the rest stay plain sources.',
  }),
  notesPagesLarge: plannerSetting({
    key: 'research.deepNotes.pagesLarge',
    default: 300,
    min: 10,
    max: 800,
    unit: 'pages',
    description: 'Pages of a Large job that are studied (a note each).',
  }),
  notesPagesPerCall: plannerSetting({
    key: 'research.deepNotes.pagesPerCall',
    default: 6,
    min: 1,
    max: 20,
    unit: 'pages',
    description:
      'Pages sent to the notes model in one call, each between random markers as untrusted text.',
  }),
  notesPageChars: plannerSetting({
    key: 'research.deepNotes.pageChars',
    default: 1800,
    min: 300,
    max: 6000,
    unit: 'characters',
    description: 'How much of one page the notes model sees.',
  }),
  notesNoteChars: plannerSetting({
    key: 'research.deepNotes.noteChars',
    default: 420,
    min: 100,
    max: 1500,
    unit: 'characters',
    description: 'Longest note kept per page; a longer note is cut.',
  }),
  notesMaxOutputTokens: plannerSetting({
    key: 'research.deepNotes.maxOutputTokens',
    default: 1800,
    min: 200,
    max: 8000,
    unit: 'tokens',
    description: 'Output limit of one notes call. It is part of the worst case held for the call.',
  }),
  notesCallTimeoutMs: plannerSetting({
    key: 'research.deepNotes.callTimeoutMs',
    default: 45_000,
    min: 3000,
    max: 180_000,
    unit: 'ms',
    description:
      'How long one notes call may take. A call that fails leaves its pages as plain sources.',
  }),
  notesStageSeconds: plannerSetting({
    key: 'research.deepNotes.stageSeconds',
    default: 600,
    min: 30,
    max: 3600,
    unit: 'seconds',
    description:
      'Time budget of the whole notes step. When it runs out the remaining pages stay plain sources.',
  }),
  notesTimeGraceSeconds: plannerSetting({
    key: 'research.deepNotes.timeGraceSeconds',
    default: 120,
    min: 0,
    max: 900,
    unit: 'seconds',
    description:
      'How many seconds the notes step may keep running after a job has used its time limit, so a job never ends much later than its limit. The notes and gap steps are counted in the job time, and a job that has used its time does not start another gap round. 0 means notes get no time once the limit is reached.',
  }),
  modelCallCapMicroUsd: plannerSetting({
    key: 'research.deepNotes.callCapMicroUsd',
    default: 100_000,
    min: 1000,
    max: 5_000_000,
    unit: 'micro-USD',
    danger: SettingDanger.Dangerous,
    description:
      'A planner or notes model whose worst case for one call costs more than this is not used (the step is skipped).',
  }),
  gapMaxRounds: plannerSetting({
    key: 'research.deepGaps.maxRounds',
    default: 2,
    min: 0,
    max: 5,
    unit: 'rounds',
    description:
      'Most times a job looks for sub-questions with weak evidence and searches again. 0 turns the gap step off.',
  }),
  gapQueriesPerRound: plannerSetting({
    key: 'research.deepGaps.queriesPerRound',
    default: 6,
    min: 1,
    max: 20,
    unit: 'queries',
    description: 'Most new queries one gap round adds.',
  }),
  gapMinNotes: plannerSetting({
    key: 'research.deepGaps.minNotes',
    default: 2,
    min: 1,
    max: 10,
    unit: 'notes',
    description: 'A sub-question with fewer notes than this has weak evidence.',
  }),
  gapSocialRounds: plannerSetting({
    key: 'research.deepGaps.socialRounds',
    default: 0,
    min: 0,
    max: 5,
    unit: 'rounds',
    description:
      'How many gap rounds also ask the paid social rows, with the first new query about a weak sub-question. Each one costs vendor money, inside the money limit of the job. 0 keeps the one social round on the topic.',
  }),
  optionQueriesPerLanguage: plannerSetting({
    key: 'research.deepOptions.queriesPerLanguage',
    default: 4,
    min: 1,
    max: 20,
    unit: 'queries',
    description:
      'Most searches the extra languages option sends in each language it adds, inside the money of that option.',
  }),
  optionQueriesPerRound: plannerSetting({
    key: 'research.deepOptions.queriesPerRound',
    default: 20,
    min: 1,
    max: 100,
    unit: 'queries',
    description:
      'Most searches one round of the exhaustive search option adds after the job finished its own, inside the money of that option.',
  }),
  followUpSharePercent: plannerSetting({
    key: 'research.deepGaps.heldBackSharePercent',
    default: 10,
    min: 0,
    max: 50,
    unit: '%',
    description:
      "Share of a job's searches kept for the follow-up rounds, so a first pass that fills the query cap still leaves room to search what stayed weak. Never more than the rounds could use. The query cap does not change. 0 holds nothing back.",
  }),
  copyOverlapPercent: plannerSetting({
    key: 'research.deepEvidence.copyOverlapPercent',
    default: 80,
    min: 50,
    max: 100,
    unit: '%',
    description:
      'A page whose text is at least this much the text of a higher-listed source is marked as the same origin, so the two are one opinion, not two. Identical text always counts once. 100 turns the marking off.',
  }),
  handoverWindowMinutes: plannerSetting({
    key: 'research.deepHandover.windowMinutes',
    default: 30,
    min: 2,
    max: 240,
    unit: 'minutes',
    description:
      'How long the report writer has after the sources are ready. With no report by then the job ends partial, with the organised source list and notes.',
  }),
  handoverMaxWindowMinutes: plannerSetting({
    key: 'research.deepHandover.maxWindowMinutes',
    default: 180,
    min: 30,
    max: 720,
    unit: 'minutes',
    description:
      'The longest a report writer that keeps reporting progress may take. A writer that is still working when the window ends is left to finish, up to this long after the sources were ready.',
  }),
  handoverRetryMinutes: plannerSetting({
    key: 'research.deepHandover.retryMinutes',
    default: 2,
    min: 1,
    max: 60,
    unit: 'minutes',
    description:
      'When the sources-ready message could not be sent (the message bus was down, or the process stopped before it went out), it is sent again after this long, until it goes out or the window ends. The writer ignores a repeat.',
  }),
  handoverPublishMax: plannerSetting({
    key: 'research.deepHandover.publishMax',
    default: 5,
    min: 1,
    max: 20,
    unit: 'sends',
    description:
      'Most times the sources-ready message is sent for one job, the first send included. It is sent again, every retry time, while no report has come back, so a writer that took the message and then stopped is tried again. The writer ignores a repeat.',
  }),
  handoverSweepSeconds: plannerSetting({
    key: 'research.deepHandover.sweepSeconds',
    default: 30,
    min: 5,
    max: 600,
    unit: 'seconds',
    description:
      'How often the waiting jobs are looked at: a job past its window ends partial, and a sources-ready message that never went out is sent again.',
  }),
  handoverSweepBatch: plannerSetting({
    key: 'research.deepHandover.sweepBatch',
    default: 100,
    min: 10,
    max: 1000,
    unit: 'jobs',
    description:
      'Most waiting jobs looked at in one scan of the hand-over sweep. The rest wait for the next scan.',
  }),
  evidenceMaxSources: plannerSetting({
    key: 'research.deepHandover.evidenceSources',
    default: 120,
    min: 40,
    max: 300,
    unit: 'sources',
    description:
      'Most sources numbered and given to the report writer: first those with a note, then the best pages read, then the best search hits.',
  }),
  evidenceExcerptChars: plannerSetting({
    key: 'research.deepHandover.excerptChars',
    default: 700,
    min: 100,
    max: 4000,
    unit: 'characters',
    description: 'How much of each source text the report writer receives besides its note.',
  }),
  reportMaxChars: plannerSetting({
    key: 'research.deepHandover.reportMaxChars',
    default: 400_000,
    min: 10_000,
    max: DEEP_RESEARCH_REPORT_CHARS_CEILING,
    unit: 'characters',
    description: 'Longest report text accepted back from the writer.',
  }),
  reportReservePercent: plannerSetting({
    key: 'research.deepHandover.reportReservePercent',
    default: 40,
    min: 5,
    max: 90,
    unit: 'percent',
    description:
      'For a job with an accepted spending limit: the share of its budget kept for writing the report. Searching and reading can never spend it. Options the person added keep their own money and are not counted. Higher gives longer reports and less searching.',
    danger: SettingDanger.Dangerous,
  }),
  reportCallMinutes: plannerSetting({
    key: 'research.deepHandover.reportCallMinutes',
    default: 15,
    min: 1,
    max: 60,
    unit: 'minutes',
    description:
      'For a job with an accepted spending limit: how long the writer may wait before it uses a payment it was granted for one part of the report. After that the payment is refused.',
  }),
  reportBookingWaitMinutes: plannerSetting({
    key: 'research.deepHandover.reportBookingWaitMinutes',
    default: 30,
    min: 1,
    max: 1440,
    unit: 'minutes',
    description:
      'For a job with an accepted spending limit: how long the final price waits, after the job ended, for the cost of report calls that were not booked yet. After that the platform carries them and the person is not charged for them.',
  }),
} as const;
