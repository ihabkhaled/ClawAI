import { HarnessStageText as Text } from '@/enums/harness-stage-text.enum';
import { VisibleProgressStageStatus } from '@/enums/visible-progress-stage-status.enum';
import type { HarnessStageRule } from '@/types/harness-stage.types';

/**
 * Every progress stage chat-service words in English (its `emitProgressStage`, `emitOrchestrationStage` and
 * research / tool / file-step emitters), and the dictionary words it is shown with.
 *
 * invariant(wire): the ids and English sentences below are the server's, in apps/claw-chat-service. A stage the
 * rules do not know (a new id, reworded text) shows the server's own text, so a drift here degrades to English
 * for that one line, never to a blank or a crash. The router-trace stages (`router:trace:*`) are worded by
 * `router-trace-label.constants.ts` instead.
 *
 * Rules are tried in order; the first whose `id` and `label` both match wins. Named groups of the patterns
 * become the `{placeholders}` of the dictionary text, so counts and model names stay data inside a sentence.
 */
export const HARNESS_STAGE_RULES: ReadonlyArray<HarnessStageRule> = [
  // --- one turn
  {
    id: /^request:accepted$/u,
    labelKey: Text.RequestAcceptedLabel,
    details: [{ key: Text.RequestAcceptedDetail }],
  },
  {
    // invariant(wire): the router's terminal stage id, ROUTER_TRACE_TERMINAL_STAGE_ID in @claw/shared-constants (a test holds them equal).
    id: /^router:selection$/u,
    label: /^Routing request$/u,
    labelKey: Text.RoutingLabel,
    details: [{ key: Text.RoutingDetail }],
  },
  {
    id: /^research:evidence$/u,
    label: /^Gathering evidence$/u,
    labelKey: Text.EvidenceStartedLabel,
    details: [{ key: Text.EvidenceStartedDetail }],
  },
  {
    id: /^research:evidence$/u,
    label: /^Evidence ready$/u,
    labelKey: Text.EvidenceReadyLabel,
    // The sentence has two optional parts, so each shape is its own pattern. The plain
    // "research tools" shapes come first, so they are never read as a tool name.
    details: [
      {
        key: Text.EvidenceReadyCount,
        pattern:
          /^Collected (?<count>\d+) evidence items using research tools\. Pages read via (?<strategies>[^.]+)\.$/u,
        extra: [{ key: Text.EvidenceReadyPages, group: 'strategies' }],
      },
      {
        key: Text.EvidenceReadyCount,
        pattern:
          /^Collected (?<count>\d+) evidence items using (?<tools>[^.]+)\. Pages read via (?<strategies>[^.]+)\.$/u,
        extra: [
          { key: Text.EvidenceReadyTools, group: 'tools' },
          { key: Text.EvidenceReadyPages, group: 'strategies' },
        ],
      },
      {
        key: Text.EvidenceReadyCount,
        pattern: /^Collected (?<count>\d+) evidence items using research tools\.$/u,
      },
      {
        key: Text.EvidenceReadyCount,
        pattern: /^Collected (?<count>\d+) evidence items using (?<tools>[^.]+)\.$/u,
        extra: [{ key: Text.EvidenceReadyTools, group: 'tools' }],
      },
    ],
  },
  {
    id: /^research:research_started$/u,
    label: /^Starting research$/u,
    labelKey: Text.ResearchStartedLabel,
    details: [{ key: Text.ResearchStartedDetail }],
  },
  {
    id: /^research:research_sources_found$/u,
    label: /^Search results found$/u,
    labelKey: Text.ResearchSourcesLabel,
    details: [{ key: Text.ResearchSourcesDetail }],
  },
  {
    id: /^research:research_fetching$/u,
    label: /^Fetching source$/u,
    labelKey: Text.ResearchFetchingLabel,
    details: [{ key: Text.ResearchFetchingDetail }],
  },
  {
    id: /^research:research_completed$/u,
    label: /^Research complete$/u,
    labelKey: Text.ResearchCompletedLabel,
    details: [{ key: Text.ResearchCompletedDetail }],
  },
  {
    id: /^research:research_failed$/u,
    label: /^Research failed$/u,
    labelKey: Text.ResearchFailedLabel,
    details: [{ key: Text.ResearchFailedDetail }],
  },
  // A site crawl rides the research stage with the server's default label; its detail is the crawler's message.
  {
    id: /^research:crawl_started$/u,
    label: /^Research update$/u,
    labelKey: Text.CrawlStartedLabel,
    details: [
      { key: Text.CrawlStartedDetail, pattern: /^Starting crawl of (?<site>.+)$/u },
      { key: Text.CrawlRobotsDetail, pattern: /^Checked (?<site>.+)\/robots\.txt$/u },
    ],
  },
  {
    id: /^research:crawl_discovering$/u,
    label: /^Research update$/u,
    labelKey: Text.CrawlDiscoveringLabel,
    details: [
      { key: Text.CrawlSitemapDetail, pattern: /^Discovered (?<count>\d+) sitemap URL\(s\)$/u },
      { key: Text.CrawlFeedDetail, pattern: /^Discovered (?<count>\d+) feed entr\(y\/ies\)$/u },
    ],
  },
  {
    id: /^research:crawl_reading_page$/u,
    label: /^Research update$/u,
    labelKey: Text.CrawlReadingLabel,
    details: [{ key: Text.CrawlPageDetail, pattern: /^Fetched (?<url>.+)$/u }],
  },
  {
    id: /^research:crawl_completed$/u,
    label: /^Research update$/u,
    labelKey: Text.CrawlCompletedLabel,
    details: [
      {
        key: Text.CrawlDoneDetail,
        pattern: /^Crawl complete: (?<count>\d+) page\(s\) fetched$/u,
      },
    ],
  },
  {
    id: /^research:[a-z_]+$/u,
    label: /^Research update$/u,
    labelKey: Text.ResearchUpdateLabel,
    details: [{ key: Text.ResearchUpdateDetail, pattern: /^Research enricher progress\.$/u }],
  },
  {
    id: /^research:continuation$/u,
    labelKey: Text.ContinuationLabel,
    details: [{ key: Text.ContinuationDetail }],
  },
  {
    id: /^response:complete$/u,
    labelKey: Text.ResponseCompleteLabel,
    details: [{ key: Text.ResponseCompleteDetail }],
  },
  {
    id: /^fallback:\d+$/u,
    labelKey: Text.FallbackLabel,
    details: [
      {
        key: Text.FallbackDetailUnknown,
        pattern: /^Switching from (?<from>.+) to another provider\/another model\.$/u,
      },
      { key: Text.FallbackDetail, pattern: /^Switching from (?<from>.+?) to (?<to>.+)\.$/u },
    ],
  },
  {
    id: /^model:.+:selected$/u,
    labelKey: Text.ModelSelectedLabel,
    details: [
      {
        key: Text.ModelSelectedDetail,
        pattern: /^(?<model>.+) is preparing the response\.$/u,
      },
    ],
  },
  {
    id: /^model:.+:streaming$/u,
    labelKey: Text.ComposingLabel,
    details: [
      {
        key: Text.ComposingDetail,
        pattern: /^(?<model>.+) is generating the final reply\.$/u,
      },
    ],
  },
  {
    id: /^judge:/u,
    labelKey: Text.VerifyingLabel,
    details: [
      {
        key: Text.VerifyingCriticDetail,
        pattern: /^Critiquing with (?<critic>.+), then checking with (?<judge>.+)\.$/u,
      },
      { key: Text.VerifyingDetail, pattern: /^Checking the draft with (?<judge>.+)\.$/u },
    ],
  },
  { id: /^response:error$/u, labelKey: Text.ResponseFailedLabel },
  {
    id: /^model-progress:understanding$/u,
    labelKey: Text.BeatUnderstandingLabel,
    details: [{ key: Text.BeatUnderstandingDetail }],
  },
  {
    id: /^model-progress:context$/u,
    labelKey: Text.BeatContextLabel,
    details: [{ key: Text.BeatContextDetail }],
  },
  {
    id: /^model-progress:answer$/u,
    labelKey: Text.BeatAnswerLabel,
    details: [
      { key: Text.BeatAnswerDetail, pattern: /^(?<model>.+) is composing a safe response\.$/u },
    ],
  },
  {
    id: /^model-progress:waiting(?::\d+|)$/u,
    labelKey: Text.BeatWaitingLabel,
    details: [{ key: Text.BeatWaitingDetail }],
  },
  {
    id: /^payg:clamped$/u,
    labelKey: Text.PaygClampedLabel,
    details: [{ key: Text.PaygClampedDetail }],
  },
  // --- tools of the agentic loop
  {
    id: /^ollama-tool:web_search:started$/u,
    labelKey: Text.ToolSearchStartedLabel,
    details: [{ key: Text.ToolSearchDetail, pattern: /^Query: (?<query>.+)$/su }],
  },
  {
    id: /^ollama-tool:web_search:completed$/u,
    labelKey: Text.ToolSearchDoneLabel,
    details: [{ key: Text.ToolSearchDetail, pattern: /^Query: (?<query>.+)$/su }],
  },
  {
    id: /^ollama-tool:web_fetch:started$/u,
    label: /^Fetching page$/u,
    labelKey: Text.ToolFetchStartedNoUrlLabel,
  },
  {
    id: /^ollama-tool:web_fetch:started$/u,
    label: /^Fetching (?<url>.+)$/su,
    labelKey: Text.ToolFetchStartedLabel,
    details: [{ key: Text.ToolFetchDetail, pattern: /^URL: (?<url>.+)$/su }],
  },
  {
    id: /^ollama-tool:web_fetch:completed$/u,
    labelKey: Text.ToolFetchDoneLabel,
    details: [{ key: Text.ToolFetchDetail, pattern: /^URL: (?<url>.+)$/su }],
  },
  {
    id: /^ollama-tool:cap-reached$/u,
    labelKey: Text.ToolCapLabel,
    details: [
      {
        key: Text.ToolCapDetail,
        pattern:
          /^Synthesizing a final answer from the evidence already gathered \(cap: (?<turns>\d+) turns \/ (?<seconds>\d+)s\)\.$/u,
      },
    ],
  },
  {
    id: /^ollama-tool:(?<tool>.+):started$/u,
    label: /^Running tool /u,
    labelKey: Text.ToolRunningLabel,
  },
  {
    id: /^ollama-tool:(?<tool>.+):completed$/u,
    label: /^Tool .+ complete$/u,
    labelKey: Text.ToolDoneLabel,
  },
  // --- stages without an id of their own: the server's id is the event type plus who acts, so the words tell them apart
  {
    id: /^response_streaming:Parallel compare$/u,
    label: /^Launching comparison$/u,
    labelKey: Text.CompareLaunchLabel,
    details: [
      {
        key: Text.CompareLaunchDetail,
        pattern: /^(?<count>\d+) models are being executed in parallel\.$/u,
      },
    ],
  },
  {
    id: /^response_streaming:Pipeline workflow$/u,
    label: /^Preparing pipeline$/u,
    labelKey: Text.PipelinePreparingLabel,
    details: [{ key: Text.PipelinePreparingDetail }],
  },
  {
    id: /^response_streaming:Pipeline workflow$/u,
    label: /^Running pipeline$/u,
    labelKey: Text.PipelineRunningLabel,
    details: [
      {
        key: Text.PipelineRunningDetail,
        pattern: /^(?<count>\d+) stages are executing in order\.$/u,
      },
    ],
  },
  {
    id: /^response_streaming:Task decomposition$/u,
    label: /^Decomposing task$/u,
    labelKey: Text.DecomposeTaskLabel,
    details: [
      {
        key: Text.DecomposeTaskDetail,
        pattern: /^Breaking the request into up to (?<count>\d+) sub-tasks\.$/u,
      },
    ],
  },
  {
    id: /^response_streaming:Task decomposition$/u,
    label: /^Executing sub-tasks$/u,
    labelKey: Text.ExecutingSubtasksLabel,
    details: [
      {
        key: Text.ExecutingSubtasksDetail,
        pattern: /^(?<count>\d+) sub-tasks are running in parallel\.$/u,
      },
    ],
  },
  // --- file work: the server's own words for the three steps
  { id: /^file-turn:reading$/u, labelKey: Text.FileReadingLabel },
  { id: /^file-turn:making$/u, labelKey: Text.FileMakingLabel },
  { id: /^file-turn:checking$/u, labelKey: Text.FileCheckingLabel },
  // --- advanced orchestration: every mode ends with `<mode>:complete` or `<mode>:error`
  {
    id: /^[a-z-]+:complete$/u,
    label: /^Complete$/u,
    labelKey: Text.CompleteLabel,
    details: [
      {
        key: Text.EscalationResolvedDetail,
        pattern: /^Resolved at tier (?<used>\d+)\/(?<total>\d+) \((?<model>.+)\)$/u,
      },
      {
        key: Text.PipelineCompleteDetail,
        pattern: /^(?<count>\d+) stages produced final output$/u,
      },
    ],
  },
  { id: /^repair:error$/u, labelKey: Text.RepairFailedLabel },
  { id: /^best-of-n:error$/u, labelKey: Text.BestOfNFailedLabel },
  { id: /^consensus:error$/u, labelKey: Text.ConsensusFailedLabel },
  { id: /^cost-ensemble:error$/u, labelKey: Text.CostEnsembleFailedLabel },
  { id: /^escalation:error$/u, labelKey: Text.EscalationFailedLabel },
  { id: /^pipeline:error$/u, labelKey: Text.PipelineFailedLabel },
  { id: /^role-pack:error$/u, labelKey: Text.RolePackFailedLabel },
  { id: /^decompose:error$/u, labelKey: Text.DecomposeFailedLabel },
  { id: /^verifier:error$/u, labelKey: Text.VerifierFailedLabel },
  {
    id: /^repair:draft$/u,
    label: /^Generating draft$/u,
    labelKey: Text.RepairDraftLabel,
    details: [
      {
        key: Text.RepairDraftDetail,
        pattern: /^Analyzing original answer for (?<count>\d+) repair type\(s\)$/u,
      },
    ],
  },
  {
    id: /^repair:critique$/u,
    label: /^Draft critique$/u,
    labelKey: Text.RepairCritiqueLabel,
    details: [{ key: Text.RepairTypesDetail, pattern: /^Repair types: (?<types>.+)$/u }],
  },
  { id: /^repair:applied$/u, label: /^Repair applied$/u, labelKey: Text.RepairAppliedLabel },
  {
    id: /^best-of-n:sample:\d+$/u,
    label: /^Sampling (?<index>\d+)\/(?<total>\d+)$/u,
    labelKey: Text.SampleLabel,
    details: [
      {
        key: Text.SampleQualityDetail,
        pattern: /^(?<model>.+) — quality (?<score>[\d.]+)$/u,
      },
    ],
  },
  {
    id: /^best-of-n:scoring$/u,
    label: /^Scoring$/u,
    labelKey: Text.ScoringLabel,
    details: [
      {
        key: Text.ScoringCountDetail,
        pattern: /^(?<count>\d+) candidates scored on quality$/u,
      },
      { key: Text.ScoringTopDetail, pattern: /^Top score (?<score>[\d.]+)$/u },
    ],
  },
  {
    id: /^best-of-n:winner$/u,
    label: /^Selecting winner$/u,
    labelKey: Text.WinnerLabel,
    details: [{ key: Text.WinnerDetail, pattern: /^(?<model>.+) — rank 1 of (?<total>\d+)$/u }],
  },
  {
    id: /^consensus:dispatch$/u,
    label: /^Dispatching candidates$/u,
    labelKey: Text.DispatchLabel,
    details: [
      { key: Text.DispatchCountDetail, pattern: /^(?<count>\d+) models in parallel$/u },
      {
        key: Text.DispatchReturnedDetail,
        pattern: /^(?<done>\d+)\/(?<total>\d+) returned$/u,
      },
    ],
  },
  {
    id: /^consensus:judge$/u,
    label: /^Judge dispatched$/u,
    labelKey: Text.JudgeDispatchedLabel,
    details: [{ key: Text.JudgeDispatchedDetail }],
  },
  {
    id: /^consensus:judge$/u,
    label: /^Judge returned$/u,
    labelKey: Text.JudgeReturnedLabel,
    details: [{ key: Text.JudgeReturnedDetail, pattern: /^Agreement score (?<score>[\d.]+)$/u }],
  },
  {
    id: /^consensus:candidate:\d+$/u,
    label: /^Candidate (?<index>\d+)\/(?<total>\d+) dispatched$/u,
    labelKey: Text.CandidateDispatchedLabel,
  },
  {
    id: /^consensus:candidate:\d+$/u,
    label: /^Candidate (?<index>\d+)\/(?<total>\d+) returned$/u,
    labelKey: Text.CandidateReturnedLabel,
    details: [{ key: Text.CandidateTimeoutDetail, pattern: /^(?<model>.+) — timeout$/u }],
  },
  {
    id: /^cost-ensemble:classify$/u,
    label: /^Classifying task$/u,
    labelKey: Text.ClassifyLabel,
    details: [
      { key: Text.ClassifyDetail, pattern: /^Scoring complexity, risk, ambiguity$/u },
      {
        key: Text.ClassifyTierDetail,
        pattern: /^Tier: (?<tier>.+) \(complexity (?<score>[\d.]+)\)$/u,
      },
    ],
  },
  {
    id: /^cost-ensemble:select$/u,
    label: /^Cost selection$/u,
    labelKey: Text.CostSelectLabel,
    details: [
      {
        key: Text.CostSelectCountDetail,
        pattern: /^Picking best of (?<count>\d+) candidate\(s\)$/u,
      },
      { key: Text.CostSelectedDetail, pattern: /^Selected candidate (?<index>\d+)$/u },
    ],
  },
  {
    id: /^cost-ensemble:provider:\d+$/u,
    label: /^Provider (?<index>\d+)\/(?<total>\d+) dispatched$/u,
    labelKey: Text.ProviderDispatchedLabel,
  },
  {
    id: /^cost-ensemble:provider:\d+$/u,
    label: /^Provider (?<index>\d+)\/(?<total>\d+) returned$/u,
    labelKey: Text.ProviderReturnedLabel,
  },
  {
    id: /^escalation:tier:\d+$/u,
    label: /^Tier (?<index>\d+)\/(?<total>\d+) dispatched$/u,
    labelKey: Text.TierDispatchedLabel,
  },
  {
    id: /^escalation:tier:\d+$/u,
    label: /^Tier (?<index>\d+)\/(?<total>\d+) returned$/u,
    labelKey: Text.TierReturnedLabel,
    details: [
      {
        key: Text.SampleQualityDetail,
        pattern: /^(?<model>.+) — quality (?<score>[\d.]+)$/u,
      },
    ],
  },
  {
    id: /^escalation:escalate:\d+$/u,
    label: /^Escalating$/u,
    labelKey: Text.EscalatingLabel,
    details: [
      {
        key: Text.EscalatingDetail,
        pattern: /^Tier (?<from>\d+) below threshold; escalating to tier (?<to>\d+)$/u,
      },
    ],
  },
  { id: /^critiquing:/u, label: /^Critiquing the draft$/u, labelKey: Text.CritiquingLabel },
  { id: /^judging:/u, label: /^Judging the response$/u, labelKey: Text.JudgingLabel },
  {
    id: /^compare-judge:/u,
    label: /^Ranking the answers side by side$/u,
    labelKey: Text.CompareJudgeLabel,
  },
  {
    id: /^pipeline:step:\d+$/u,
    label: /^Step (?<index>\d+)\/(?<total>\d+): (?<name>.+)$/su,
    labelKey: Text.PipelineStepLabel,
  },
  {
    id: /^role-pack:role:.+$/u,
    label: /^Role (?<role>.+) dispatched$/u,
    labelKey: Text.RoleDispatchedLabel,
  },
  {
    id: /^role-pack:role:.+$/u,
    label: /^Role (?<role>.+) returned$/u,
    labelKey: Text.RoleReturnedLabel,
  },
  {
    id: /^role-pack:aggregate$/u,
    label: /^Aggregating$/u,
    labelKey: Text.AggregatingLabel,
    details: [
      {
        key: Text.AggregatingRolesDetail,
        pattern: /^Selecting best output from (?<count>\d+) role\(s\)$/u,
      },
    ],
  },
  {
    id: /^decompose:plan$/u,
    label: /^Decomposing prompt$/u,
    labelKey: Text.DecomposePlanLabel,
    details: [
      {
        key: Text.DecomposePlanningDetail,
        pattern: /^Planning up to (?<count>\d+) sub-tasks$/u,
      },
      { key: Text.DecomposePlannedDetail, pattern: /^(?<count>\d+) sub-tasks planned$/u },
    ],
  },
  {
    id: /^decompose:subtask:\d+$/u,
    label: /^Sub-task (?<index>\d+)\/(?<total>\d+)$/u,
    labelKey: Text.SubtaskLabel,
  },
  {
    id: /^decompose:aggregate$/u,
    label: /^Aggregating$/u,
    labelKey: Text.AggregatingLabel,
    details: [
      {
        key: Text.AggregatingDetail,
        pattern: /^Merging sub-task results into a final answer$/u,
      },
      {
        key: Text.AggregatingMergedDetail,
        pattern: /^(?<count>\d+) sub-tasks merged$/u,
      },
    ],
  },
  {
    id: /^verifier:draft$/u,
    label: /^Generating$/u,
    labelKey: Text.GeneratingLabel,
    details: [
      {
        key: Text.GeneratingDraftReadyDetail,
        pattern: /^Draft ready \((?<count>\d+) chars\)$/u,
      },
    ],
  },
  {
    id: /^verifier:check:\d+$/u,
    label: /^Verifier judging$/u,
    labelKey: Text.VerifierJudgingLabel,
    details: [
      {
        key: Text.VerifierJudgingDetail,
        pattern: /^Scoring factuality \/ completeness \/ safety \/ formatting$/u,
      },
      { key: Text.ScoreDetail, pattern: /^Score (?<score>[\d.]+)$/u },
    ],
  },
  {
    id: /^verifier:revise:\d+$/u,
    label: /^Revising \(round (?<round>\d+)\)$/u,
    labelKey: Text.RevisingLabel,
    details: [
      {
        key: Text.RevisingDetail,
        pattern: /^Applying (?<count>\d+) suggestion\(s\)$/u,
      },
      { key: Text.ScoreDetail, pattern: /^Score (?<score>[\d.]+)$/u },
    ],
  },
];

/** Who acts, as the server names it (a model is shown by its own name, as data), and the words for it. */
export const HARNESS_ACTOR_NAME_KEYS: Readonly<Record<string, Text>> = Object.freeze({
  'Auto router': Text.ActorAutoRouter,
  'Research workflow': Text.ActorResearchWorkflow,
  'Research enricher': Text.ActorResearchEnricher,
  Research: Text.ActorResearch,
  'Fallback handler': Text.ActorFallbackHandler,
  'Execution pipeline': Text.ActorExecutionPipeline,
  Orchestration: Text.ActorOrchestration,
  'Parallel compare': Text.ActorParallelCompare,
  'Pipeline workflow': Text.ActorPipelineWorkflow,
  'Task decomposition': Text.ActorTaskDecomposition,
  Files: Text.ActorFiles,
  'Pay-as-you-go credit': Text.ActorPaygCredit,
  'Ollama agentic tools': Text.ActorAgenticTools,
});

/** The words of a stage's status pill, the same ones the orchestration timeline uses. */
export const HARNESS_STAGE_STATUS_LABEL_KEYS: Readonly<Record<VisibleProgressStageStatus, string>> =
  {
    [VisibleProgressStageStatus.QUEUED]: 'orchestrationStage.status.pending',
    [VisibleProgressStageStatus.ACTIVE]: 'orchestrationStage.status.active',
    [VisibleProgressStageStatus.COMPLETED]: 'orchestrationStage.status.done',
    [VisibleProgressStageStatus.ERROR]: 'orchestrationStage.status.failed',
  };
