import { CheckCircle, Loader2, Play } from 'lucide-react';

import { CompareCriticControls } from '@/components/chat/compare-critic-controls';
import { CompareJudgeControls } from '@/components/chat/compare-judge-controls';
import { ComposerAttachmentChips } from '@/components/chat/composer-attachment-chips';
import { ComposerAttachmentTray } from '@/components/chat/composer-attachment-tray';
import { ComposerDropzone } from '@/components/chat/composer-dropzone';
import { ComposerPlusMenu } from '@/components/chat/composer-plus-menu';
import { ComposerResearchChip } from '@/components/chat/composer-research-chip';
import { ParallelModelSelector } from '@/components/chat/parallel-model-selector';
import { PluginPromptsHost } from '@/components/chat/plugin-prompts-host';
import { RichPromptTextarea } from '@/components/chat/rich-prompt-textarea';
import { VoiceVideoRecorder } from '@/components/chat/voice-video-recorder';
import { DeepResearchGateDialogLazy } from '@/components/research/deep/chat/deep-research-gate-dialog.lazy';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DEEP_RESEARCH_SURFACE_SUPPORT } from '@/constants/deep-research-chat.constants';
import { ResearchMode } from '@/enums/research-mode.enum';
import { ResearchSurface } from '@/enums/research-surface.enum';
import { useModelMediaCapabilities } from '@/hooks/chat/use-model-media-capabilities';
import type { InThreadComparePanelProps } from '@/types';
import { appendToDraft } from '@/utilities/prompt-template.utility';

export function InThreadComparePanel({
  threadId,
  open,
  onOpenChange,
  selectedModels,
  onToggleModel,
  prompt,
  onPromptChange,
  onSend,
  result,
  isPending,
  canSend,
  judgeEnabled,
  onJudgeEnabledChange,
  judgeModel,
  onJudgeModelChange,
  judgeModelOptions,
  judgeModelOptionsLoading,
  criticEnabled,
  onCriticEnabledChange,
  criticModel,
  onCriticModelChange,
  research,
  onResearchChange,
  researchProviders,
  isResearchProvidersLoading,
  allowJudgeMode,
  allowCriticReview,
  allowResearchMode,
  localOnly,
  selectedFileIds,
  onSelectedFileIdsChange,
  onIngestFiles,
  isUploading,
  attachmentTray,
  attachmentChips,
  pluginMentions,
  deepResearchGate,
  t,
}: InThreadComparePanelProps): React.ReactElement {
  // Recorder gating is model-independent: see useModelMediaCapabilities. The
  // recording goes to every lane and each lane gets the transcript / frames.
  const mediaCapabilities = useModelMediaCapabilities();

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              {t('compare.title')}
              <Badge variant="secondary" className="text-xs">
                {selectedModels.length} {t('nav.models')}
              </Badge>
            </DialogTitle>
          </DialogHeader>
          {/* The whole dialog body takes a dropped file, not only the prompt:
            the owner asked for a drop anywhere on the panel, the way ChatGPT
            and Claude behave. Scoping it to the prompt field (the previous
            choice) made the target a few rows tall. */}
          <ComposerDropzone
            onFiles={onIngestFiles}
            disabled={isPending}
            className="space-y-4 xl:grid xl:grid-cols-2 xl:gap-6 xl:space-y-0"
            testId="in-thread-compare-dropzone"
          >
            <div className="space-y-4">
              <ParallelModelSelector
                selectedModels={selectedModels}
                onToggleModel={onToggleModel}
                selectionError={null}
                localOnly={localOnly}
                t={t}
              />

              {allowJudgeMode ? (
                <CompareJudgeControls
                  judgeEnabled={judgeEnabled}
                  onJudgeEnabledChange={onJudgeEnabledChange}
                  judgeModel={judgeModel}
                  onJudgeModelChange={onJudgeModelChange}
                  judgeModelOptions={judgeModelOptions}
                  judgeModelOptionsLoading={judgeModelOptionsLoading}
                  t={t}
                />
              ) : null}

              {allowJudgeMode && allowCriticReview && judgeEnabled ? (
                <CompareCriticControls
                  criticEnabled={criticEnabled}
                  onCriticEnabledChange={onCriticEnabledChange}
                  criticModel={criticModel}
                  onCriticModelChange={onCriticModelChange}
                  criticModelOptions={judgeModelOptions}
                  criticModelOptionsLoading={judgeModelOptionsLoading}
                  t={t}
                />
              ) : null}
            </div>

            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {/* The same grouped "+" menu as the chat composer (rules/59). This Compare runs in
                  a thread, so its Context section is the thread's: packs, what is sent, memory. */}
                <ComposerPlusMenu
                  disabled={isPending}
                  selectedFileIds={selectedFileIds}
                  onSelectedFileIdsChange={onSelectedFileIdsChange}
                  ingestFiles={onIngestFiles}
                  isUploadingAttachment={isUploading}
                  canResearch={allowResearchMode}
                  research={research}
                  onResearchChange={onResearchChange}
                  researchProviders={researchProviders}
                  isResearchProvidersLoading={isResearchProvidersLoading}
                  deepResearch={DEEP_RESEARCH_SURFACE_SUPPORT[ResearchSurface.IN_THREAD_COMPARE]}
                  threadId={threadId}
                  draft={prompt}
                  onInsertPrompt={(text: string) => onPromptChange(appendToDraft(prompt, text))}
                />
                {/* Same recorder the chat composer and the nine labs render; the
                  consent dialog ships inside it, so it comes along. */}
                <VoiceVideoRecorder
                  canSendAudio={mediaCapabilities.canSendAudio}
                  canSendVideo={mediaCapabilities.canSendVideo}
                  onRecorded={(file) => onIngestFiles([file])}
                  disabled={isPending}
                />
                {/* While research is on, a chip names the mode, as in chat. */}
                {allowResearchMode && research.mode !== ResearchMode.NONE ? (
                  <ComposerResearchChip
                    value={research}
                    providers={researchProviders}
                    isProvidersLoading={isResearchProvidersLoading}
                    onChange={onResearchChange}
                    disabled={isPending}
                    deepResearch={DEEP_RESEARCH_SURFACE_SUPPORT[ResearchSurface.IN_THREAD_COMPARE]}
                  />
                ) : null}
              </div>

              <ComposerAttachmentTray {...attachmentTray} />
              <ComposerAttachmentChips {...attachmentChips} />
              <form
                className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end"
                onSubmit={(e) => {
                  e.preventDefault();
                  onSend();
                }}
              >
                <RichPromptTextarea
                  value={prompt}
                  onChange={onPromptChange}
                  onSubmit={onSend}
                  allowEmptySubmit={selectedFileIds.length > 0}
                  pluginMentions={pluginMentions}
                  placeholder={t('compare.sendPrompt')}
                  ariaLabel={t('compare.sendPrompt')}
                  disabled={isPending}
                  className="w-full min-w-0 flex-1"
                />
                <Button
                  type="submit"
                  disabled={!canSend || isPending}
                  size="sm"
                  className="w-full sm:w-auto"
                >
                  {isPending ? (
                    <Loader2 className="me-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="me-2 h-4 w-4" />
                  )}
                  {isPending ? t('compare.comparing') : t('compare.sendPrompt')}
                </Button>
              </form>

              {/* A platform tool can ask while the lanes run: connect it, or allow this action. */}
              {isPending || result ? <PluginPromptsHost conversationId={threadId} /> : null}

              {result ? (
                <div className="bg-muted flex items-center gap-2 rounded-md p-3 text-sm">
                  <CheckCircle className="h-4 w-4 text-green-500" />
                  <span className="text-muted-foreground">
                    {t('compare.processingMessage', { count: selectedModels.length })}
                  </span>
                </div>
              ) : null}
            </div>
          </ComposerDropzone>
        </DialogContent>
      </Dialog>
      {/* The box before a Deep research send, once for the panel (rules/59). */}
      {deepResearchGate.open ? <DeepResearchGateDialogLazy {...deepResearchGate} /> : null}
    </>
  );
}
