'use client';

import { ArrowRight, GitCompareArrows, Loader2, Send } from 'lucide-react';

import { ChatLimitNoticeCard } from '@/components/chat/chat-limit-notice-card';
import { CompareCriticControls } from '@/components/chat/compare-critic-controls';
import { CompareJudgeControls } from '@/components/chat/compare-judge-controls';
import { ComposerAttachmentChips } from '@/components/chat/composer-attachment-chips';
import { ComposerAttachmentTray } from '@/components/chat/composer-attachment-tray';
import { ComposerDropzone } from '@/components/chat/composer-dropzone';
import { ComposerPlusMenu } from '@/components/chat/composer-plus-menu';
import { ComposerResearchChip } from '@/components/chat/composer-research-chip';
import { DailyTokenIndicator } from '@/components/chat/daily-token-indicator';
import { ParallelModelSelector } from '@/components/chat/parallel-model-selector';
import { ParallelResultsGrid } from '@/components/chat/parallel-results-grid';
import { ParallelSummaryBar } from '@/components/chat/parallel-summary-bar';
import { PluginPromptsHost } from '@/components/chat/plugin-prompts-host';
import { RichPromptTextarea } from '@/components/chat/rich-prompt-textarea';
import { ParallelLaneCard } from '@/components/chat/stream/parallel-lane-card';
import { UpgradeCtaBanner } from '@/components/chat/upgrade-cta-banner';
import { VoiceVideoRecorder } from '@/components/chat/voice-video-recorder';
import { EmptyState } from '@/components/common/empty-state';
import { PageHeader } from '@/components/common/page-header';
import { DeepResearchGateDialogLazy } from '@/components/research/deep/chat/deep-research-gate-dialog.lazy';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ORCHESTRATION_PROMPT_MAX_ROWS, ORCHESTRATION_PROMPT_MIN_ROWS } from '@/constants';
import { DEEP_RESEARCH_SURFACE_SUPPORT } from '@/constants/deep-research-chat.constants';
import { AlertVariant, PlanFeature, ResearchMode } from '@/enums';
import { ResearchSurface } from '@/enums/research-surface.enum';
import { usePlanFeatures } from '@/hooks/auth/use-plan-features';
import { useModelMediaCapabilities } from '@/hooks/chat/use-model-media-capabilities';
import { useParallelComparePage } from '@/hooks/chat/use-parallel-compare-page';
import { useSurfaceLimitNotice } from '@/hooks/chat/use-surface-limit-notice';
import { useScrollIntoViewWhen } from '@/hooks/highlights/use-scroll-into-view-when';
import { appendToDraft } from '@/utilities/prompt-template.utility';

export default function ComparePage() {
  const {
    t,
    contextPackIds,
    setContextPackIds,
    selectedModels,
    prompt,
    setPrompt,
    handleToggleModel,
    handleSend,
    deepResearchGate,
    isPending,
    canSend,
    selectionError,
    pollingMessages,
    isPolling,
    allResponded,
    errorMessage,
    laneStreams,
    handleViewInThread,
    judgeEnabled,
    setJudgeEnabled,
    judgeModel,
    setJudgeModel,
    judgeModelOptions,
    isJudgeModelOptionsLoading,
    criticEnabled,
    setCriticEnabled,
    criticModel,
    setCriticModel,
    research,
    setResearch,
    researchProviders,
    isResearchProvidersLoading,
    selectedFileIds,
    setSelectedFileIds,
    ingestFiles,
    isUploading,
    attachmentTray,
    attachmentChips,
    pluginMentions,
    upgradeFeature,
    clearUpgradeFeature,
    threadId,
  } = useParallelComparePage();

  // Recorder gating is model-independent: see useModelMediaCapabilities. The
  // recording goes to every lane and each lane gets the transcript / frames.
  const mediaCapabilities = useModelMediaCapabilities();
  const planFeatures = usePlanFeatures();
  const canJudge = planFeatures.has(PlanFeature.ALLOW_JUDGE_MODE);
  const canResearch = planFeatures.has(PlanFeature.ALLOW_RESEARCH_MODE);
  const canCritic = planFeatures.has(PlanFeature.ALLOW_CRITIC_REVIEW);
  // A send refused for a plan limit shows the same card a thread shows.
  const limitNotice = useSurfaceLimitNotice(isPending);
  const limitNoticeRef = useScrollIntoViewWhen(limitNotice !== null, 'nearest');

  const showLoading = isPending || (isPolling && pollingMessages.length === 0);
  const showResults = pollingMessages.length > 0;
  const showEmpty =
    !isPending && !isPolling && pollingMessages.length === 0 && errorMessage === null;

  // The whole page takes a dropped file, not only the prompt box; the overlay
  // covers the page while a file is dragged over it.
  return (
    <ComposerDropzone
      onFiles={ingestFiles}
      disabled={isPending || isPolling}
      className="space-y-6"
      testId="compare-page-dropzone"
    >
      <PageHeader title={t('compare.title')} description={t('compare.description')} />

      <DailyTokenIndicator />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-1">
          <div className="space-y-4">
            <div data-tour="compare-models">
              <ParallelModelSelector
                selectedModels={selectedModels}
                onToggleModel={handleToggleModel}
                selectionError={selectionError}
                t={t}
              />
            </div>
            {canJudge ? (
              <div data-tour="compare-judge">
                <CompareJudgeControls
                  judgeEnabled={judgeEnabled}
                  onJudgeEnabledChange={setJudgeEnabled}
                  judgeModel={judgeModel}
                  onJudgeModelChange={setJudgeModel}
                  judgeModelOptions={judgeModelOptions}
                  judgeModelOptionsLoading={isJudgeModelOptionsLoading}
                  t={t}
                />
              </div>
            ) : null}
            {canJudge && canCritic && judgeEnabled ? (
              <CompareCriticControls
                criticEnabled={criticEnabled}
                onCriticEnabledChange={setCriticEnabled}
                criticModel={criticModel}
                onCriticModelChange={setCriticModel}
                criticModelOptions={judgeModelOptions}
                criticModelOptionsLoading={isJudgeModelOptionsLoading}
                t={t}
              />
            ) : null}
          </div>
        </div>

        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardContent className="pt-4">
              <ComposerAttachmentTray {...attachmentTray} />
              <ComposerAttachmentChips {...attachmentChips} />
              {/* RichPromptTextarea, not a bare Textarea: Enter sends on desktop and is a
                  newline on touch, with the IME guard (rules/40, rules/59). */}
              <div data-tour="compare-prompt">
                <RichPromptTextarea
                  value={prompt}
                  onChange={setPrompt}
                  onSubmit={canSend ? handleSend : undefined}
                  allowEmptySubmit={selectedFileIds.length > 0}
                  pluginMentions={pluginMentions}
                  placeholder={t('compare.sendPrompt')}
                  ariaLabel={t('compare.sendPrompt')}
                  disabled={isPending || isPolling}
                  minRows={ORCHESTRATION_PROMPT_MIN_ROWS}
                  maxRows={ORCHESTRATION_PROMPT_MAX_ROWS}
                  className="min-h-[100px]"
                />
              </div>
              <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 sm:flex sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {/* The grouped "+" menu chat has (Attach, Context, Tools). Compare has no
                      thread until it runs, so the pack picker holds its choice for the run. */}
                  <ComposerPlusMenu
                    disabled={isPending || isPolling}
                    selectedFileIds={selectedFileIds}
                    onSelectedFileIdsChange={setSelectedFileIds}
                    ingestFiles={ingestFiles}
                    isUploadingAttachment={isUploading}
                    canResearch={canResearch}
                    research={research}
                    onResearchChange={setResearch}
                    researchProviders={researchProviders}
                    isResearchProvidersLoading={isResearchProvidersLoading}
                    deepResearch={DEEP_RESEARCH_SURFACE_SUPPORT[ResearchSurface.COMPARE]}
                    threadId={null}
                    draft={prompt}
                    onInsertPrompt={(text: string) => setPrompt(appendToDraft(prompt, text))}
                    draftContextPacks={{ selectedIds: contextPackIds, onChange: setContextPackIds }}
                  />
                  {/* Same recorder the chat composer and the nine labs render;
                      the consent dialog ships inside it, so it comes along. */}
                  <VoiceVideoRecorder
                    canSendAudio={mediaCapabilities.canSendAudio}
                    canSendVideo={mediaCapabilities.canSendVideo}
                    onRecorded={(file) => ingestFiles([file])}
                    disabled={isPending || isPolling}
                  />
                  {/* While research is on, a chip names the mode, as in chat. */}
                  {canResearch && research.mode !== ResearchMode.NONE ? (
                    <ComposerResearchChip
                      value={research}
                      providers={researchProviders}
                      isProvidersLoading={isResearchProvidersLoading}
                      onChange={setResearch}
                      disabled={isPending || isPolling}
                      deepResearch={DEEP_RESEARCH_SURFACE_SUPPORT[ResearchSurface.COMPARE]}
                    />
                  ) : null}
                </div>
                <Button onClick={handleSend} disabled={!canSend} className="w-full sm:w-auto">
                  {isPending || isPolling ? (
                    <Loader2 className="me-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="me-2 h-4 w-4" />
                  )}
                  {isPending || isPolling ? t('compare.comparing') : t('compare.sendPrompt')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {upgradeFeature !== null ? (
        <UpgradeCtaBanner feature={upgradeFeature} onDismiss={clearUpgradeFeature} t={t} />
      ) : null}

      {limitNotice === null ? null : (
        <div
          ref={limitNoticeRef}
          role="group"
          aria-label={t(limitNotice.titleKey)}
          tabIndex={-1}
          className="focus-visible:ring-ring mx-auto w-full max-w-3xl scroll-m-4 rounded-lg focus-visible:ring-2 focus-visible:outline-none"
        >
          <ChatLimitNoticeCard notice={limitNotice} />
        </div>
      )}

      {errorMessage !== null ? (
        <Alert
          variant={AlertVariant.Error}
          title={t('orchestrationShell.errorTitle')}
          description={errorMessage}
        />
      ) : null}

      {/* A platform tool can ask here too (connect it, allow this action): the lanes wait for the
          answer, and the same cards chat shows appear above them. One question for the whole run. */}
      {isPending || isPolling ? <PluginPromptsHost conversationId={threadId} /> : null}

      {showLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {selectedModels.map((m) => (
            <ParallelLaneCard
              key={`${m.provider}:${m.model}`}
              provider={m.provider}
              model={m.model}
              lane={laneStreams[`${m.provider}:${m.model}`]}
            />
          ))}
        </div>
      ) : null}

      {showResults ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">{t('compare.results')}</span>
              <Badge variant="secondary">
                {pollingMessages.length} / {selectedModels.length}
              </Badge>
              {isPolling ? (
                <Loader2 className="text-muted-foreground h-3.5 w-3.5 animate-spin" />
              ) : null}
            </div>
            {allResponded ? (
              <Button variant="outline" size="sm" onClick={handleViewInThread}>
                {t('compare.viewInThread')}
                <ArrowRight className="ms-1.5 h-3.5 w-3.5" />
              </Button>
            ) : null}
          </div>

          {allResponded ? <ParallelSummaryBar messages={pollingMessages} t={t} /> : null}

          <div data-tour="compare-results">
            <ParallelResultsGrid messages={pollingMessages} prompt={prompt} t={t} />
          </div>
        </div>
      ) : null}

      {showEmpty ? (
        <EmptyState
          icon={GitCompareArrows}
          title={t('compare.noResults')}
          description={t('compare.description')}
        />
      ) : null}

      {deepResearchGate.open ? <DeepResearchGateDialogLazy {...deepResearchGate} /> : null}
    </ComposerDropzone>
  );
}
