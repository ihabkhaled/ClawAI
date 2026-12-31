import { Sparkles } from 'lucide-react';

import { ChatLimitNoticeCard } from '@/components/chat/chat-limit-notice-card';
import { ComposerAttachmentChips } from '@/components/chat/composer-attachment-chips';
import { ComposerAttachmentTray } from '@/components/chat/composer-attachment-tray';
import { ComposerDropzone } from '@/components/chat/composer-dropzone';
import { ComposerPlusMenu } from '@/components/chat/composer-plus-menu';
import { ComposerResearchChip } from '@/components/chat/composer-research-chip';
import { NarrationLog } from '@/components/chat/narration-log';
import { OrchestrationPageHeader } from '@/components/chat/orchestration/orchestration-page-header';
import { OrchestrationSingleModelSelect } from '@/components/chat/orchestration/orchestration-single-model-select';
import { OrchestrationStageTimeline } from '@/components/chat/orchestration/orchestration-stage-timeline';
import { PluginPromptsHost } from '@/components/chat/plugin-prompts-host';
import { RichPromptTextarea } from '@/components/chat/rich-prompt-textarea';
import { VoiceVideoRecorder } from '@/components/chat/voice-video-recorder';
import { LoadingState } from '@/components/common/loading-state';
import { UploadProgressIndicator } from '@/components/files/upload-progress-indicator';
import { DeepResearchGateDialogLazy } from '@/components/research/deep/chat/deep-research-gate-dialog.lazy';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ORCHESTRATION_PROMPT_MAX_ROWS, ORCHESTRATION_PROMPT_MIN_ROWS } from '@/constants';
import { NOOP_FILE_INGEST } from '@/constants/composer-attachment.constants';
import { DEEP_RESEARCH_SURFACE_SUPPORT } from '@/constants/deep-research-chat.constants';
import { AlertVariant } from '@/enums/alert-variant.enum';
import { LoadingStateVariant } from '@/enums/loading-state.enum';
import { PlanFeature } from '@/enums/plan-feature.enum';
import { ResearchMode } from '@/enums/research-mode.enum';
import { ResearchSurface } from '@/enums/research-surface.enum';
import { usePlanFeatures } from '@/hooks/auth/use-plan-features';
import { useModelMediaCapabilities } from '@/hooks/chat/use-model-media-capabilities';
import { useSurfaceLimitNotice } from '@/hooks/chat/use-surface-limit-notice';
import { useScrollIntoViewWhen } from '@/hooks/highlights/use-scroll-into-view-when';
import { cn } from '@/lib/utils';
import type { OrchestrationPageShellProps } from '@/types/orchestration.types';
import { hasSendableInput } from '@/utilities/composer-send.utility';
import { appendToDraft } from '@/utilities/prompt-template.utility';

// Shared shell every orchestration lab page composes around.
//
// Responsibilities:
//   1. Render the gradient hero header (icon + title + description + badge).
//   2. Stack a 2-column layout on desktop, 1-column on mobile, with the
//      input column on the left and the output column on the right.
//   3. Enforce single-model selection — the submit button is disabled
//      until `selectedModel !== null` AND `prompt.trim().length > 0`
//      (plus any per-page `isSubmitDisabled` host gate).
//   4. Manage the four output states:
//      a. live progress (RuntimeProgressPanel + OrchestrationStageTimeline)
//      b. loading skeleton (when isPending && !hasProgress)
//      c. result slot (the host page's result card)
//      d. empty slot (initial state before submission)
//   5. Surface back-end errors via the Alert primitive (variant=Error).
//
// The container is `flex h-full min-h-0 flex-col` with `overflow-y-auto`
// on the scrolling body, which fixes the scroll-overflow class of bug
// that has bitten the orchestration pages historically.
export function OrchestrationPageShell({
  conversationId,
  headerIcon,
  headerTitle,
  headerDescription,
  headerBadge,
  selectedModel,
  composer,
  onModelChange,
  prompt,
  onPromptChange,
  promptPlaceholder,
  promptLabel,
  extraFieldsSlot,
  onSubmit,
  submitLabel,
  isSubmitDisabled,
  isPending,
  hasProgress,
  stages,
  narration,
  resultSlot,
  emptySlot,
  errorMessage,
  t,
  className,
}: OrchestrationPageShellProps): React.ReactElement {
  const mediaCapabilities = useModelMediaCapabilities();
  // Same gate as the chat composer (use-message-composer.ts): research is a
  // paid feature, and a lab is not an exception to that.
  const planFeatures = usePlanFeatures();
  const canResearch = planFeatures.has(PlanFeature.ALLOW_RESEARCH_MODE);
  // A file's progress reaches 100% the instant the last byte lands; the real
  // completion (server-side reassembly, the antivirus/magic-byte scan, the id
  // landing in composer.selectedFileIds) happens after that. Both the submit
  // button and RichPromptTextarea's Enter-key handler gate on this same
  // `canSubmit`, so this is the one place that has to know an upload is still
  // running — otherwise a message sent in that window went out with no
  // attachment at all, and the model answered as if nothing had been
  // attached (2026-09-24).
  const isAttachmentUploading = composer !== undefined && composer.isUploading;
  const canSubmit =
    !isPending &&
    selectedModel !== null &&
    // Words or files — an attachment alone is a complete request.
    hasSendableInput(prompt, composer?.selectedFileIds.length ?? 0) &&
    isSubmitDisabled !== true &&
    !isAttachmentUploading;

  // A plan limit explains the refused run, so it replaces the generic error line.
  const limitNotice = useSurfaceLimitNotice(isPending);
  // Only after the send ends: what is drawn above the card while it runs leaves then, and would
  // carry an already scrolled card up out of view.
  const limitNoticeRef = useScrollIntoViewWhen(limitNotice !== null && !isPending, 'nearest');
  const hasError = errorMessage !== undefined && errorMessage !== null && errorMessage !== '';
  const hasResult = resultSlot !== undefined && resultSlot !== null && !isPending && !hasError;
  const showEmpty = !isPending && !hasError && !hasResult;
  const showSkeleton = isPending && !hasProgress;
  const showProgress = isPending && hasProgress;

  const resolvedPromptLabel = promptLabel ?? t('orchestrationShell.promptLabel');
  const resolvedPromptPlaceholder = promptPlaceholder ?? t('orchestrationShell.promptPlaceholder');

  // The whole lab page takes a dropped file, not only the prompt box: the
  // overlay covers the page while a file is dragged over it. Paste still works
  // anywhere on it and only swallows the event when it carried files.
  return (
    <ComposerDropzone
      onFiles={composer?.ingestFiles ?? NOOP_FILE_INGEST}
      disabled={composer === undefined || isPending}
      className={cn('flex h-full min-h-0 flex-col', className)}
      testId="orchestration-page-dropzone"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 sm:px-6">
        <OrchestrationPageHeader
          icon={headerIcon}
          title={headerTitle}
          description={headerDescription}
          badge={headerBadge}
        />

        {/* Two columns from `lg`, not `md`: at 768px the open sidebar leaves about 460px, which gave
            the output column 88px (one letter per line). Below `lg` the output sits under the form. */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:gap-6">
          {/* ─── Input column ────────────────────────────────────── */}
          <section
            aria-label={t('orchestrationShell.inputColumnLabel')}
            className="flex flex-col gap-3"
          >
            <Card>
              <CardContent className="space-y-4 p-4 sm:p-5">
                <OrchestrationSingleModelSelect
                  value={selectedModel}
                  onChange={onModelChange}
                  disabled={isPending}
                  t={t}
                />

                <div className="space-y-2">
                  <label
                    htmlFor="orchestration-prompt"
                    className="text-foreground block text-sm font-medium"
                  >
                    {resolvedPromptLabel}
                  </label>
                  {/* Attachments live in the shell, not in nine pages. Until
                      now only Compare had them, so whether you could hand a
                      model a document depended on which lab you opened. A page
                      that passes no composer renders exactly as before. */}
                  {/* RichPromptTextarea, not a bare Textarea: the labs used a
                      fixed `rows={6}` box with no Enter-to-send and no IME
                      guard, so typing a long prompt scrolled inside six rows
                      and a CJK composition could not be confirmed safely. It
                      is the same component chat and compare already use. */}
                  {composer === undefined ? null : (
                    <ComposerAttachmentTray {...composer.attachmentTray} />
                  )}
                  {composer === undefined ? null : (
                    <ComposerAttachmentChips {...composer.attachmentChips} />
                  )}
                  <RichPromptTextarea
                    id="orchestration-prompt"
                    value={prompt}
                    onChange={onPromptChange}
                    onSubmit={canSubmit ? onSubmit : undefined}
                    allowEmptySubmit={(composer?.selectedFileIds.length ?? 0) > 0}
                    pluginMentions={composer?.pluginMentions}
                    placeholder={resolvedPromptPlaceholder}
                    disabled={isPending}
                    minRows={ORCHESTRATION_PROMPT_MIN_ROWS}
                    maxRows={ORCHESTRATION_PROMPT_MAX_ROWS}
                    className="min-h-[8rem]"
                  />
                </div>

                {composer === undefined ? null : (
                  <div
                    data-testid="orchestration-attachments"
                    className="flex flex-wrap items-center gap-2"
                  >
                    {/* The same grouped "+" menu chat has (Attach, Context, Tools): a lab is a
                        surface over chat, not a second product (rules/59). A lab has no
                        thread until it runs, so the pack picker holds its choice for the run. */}
                    <ComposerPlusMenu
                      disabled={isPending}
                      selectedFileIds={composer.selectedFileIds}
                      onSelectedFileIdsChange={composer.setSelectedFileIds}
                      ingestFiles={composer.ingestFiles}
                      isUploadingAttachment={composer.isUploading}
                      canResearch={canResearch}
                      research={composer.research}
                      onResearchChange={composer.setResearch}
                      researchProviders={composer.researchProviders}
                      isResearchProvidersLoading={composer.isResearchProvidersLoading}
                      deepResearch={DEEP_RESEARCH_SURFACE_SUPPORT[ResearchSurface.LAB]}
                      threadId={null}
                      draft={prompt}
                      // The lab runs one picked model, so Effort greys what that model lacks, as in chat.
                      effortModel={selectedModel}
                      onInsertPrompt={(text: string) => onPromptChange(appendToDraft(prompt, text))}
                      draftContextPacks={{
                        selectedIds: composer.contextPackIds,
                        onChange: composer.setContextPackIds,
                      }}
                    />
                    {/* One wiring here gives all nine lab pages voice and video
                        notes, exactly as it did attachments. */}
                    <VoiceVideoRecorder
                      canSendAudio={mediaCapabilities.canSendAudio}
                      canSendVideo={mediaCapabilities.canSendVideo}
                      onRecorded={(file) => composer.ingestFiles([file])}
                      disabled={isPending}
                    />
                    {/* Web research was complete on the backend for every lab and never ran,
                        because no lab put `researchMode` on a payload. It lives in the "+"
                        menu, and a chip names the mode while it is on, as in chat. */}
                    {canResearch && composer.research.mode !== ResearchMode.NONE ? (
                      <ComposerResearchChip
                        value={composer.research}
                        providers={composer.researchProviders}
                        isProvidersLoading={composer.isResearchProvidersLoading}
                        onChange={composer.setResearch}
                        disabled={isPending}
                        deepResearch={DEEP_RESEARCH_SURFACE_SUPPORT[ResearchSurface.LAB]}
                      />
                    ) : null}
                  </div>
                )}

                {/* An upload runs in the background after a paste or a drop,
                    and until now the labs said nothing while it did — a large
                    file looked like nothing had happened, so people dropped it
                    again. Each file now has its own tile and state above the
                    prompt (the same tray + chips as chat), so this line is the
                    same one-sentence summary the chat composer shows. */}
                {composer !== undefined && composer.isUploading ? (
                  <p
                    data-testid="orchestration-upload-status"
                    aria-live="polite"
                    className="text-muted-foreground text-xs"
                  >
                    {t('chat.attachment.uploading')}
                  </p>
                ) : null}

                {composer !== undefined && composer.progress !== null ? (
                  <UploadProgressIndicator progress={composer.progress} />
                ) : null}

                {extraFieldsSlot !== undefined && extraFieldsSlot !== null ? (
                  <div className="space-y-3">{extraFieldsSlot}</div>
                ) : null}

                <Button type="button" onClick={onSubmit} disabled={!canSubmit} className="w-full">
                  {submitLabel}
                </Button>

                {selectedModel === null ? (
                  <p className="text-muted-foreground text-xs">
                    {t('orchestrationShell.pickModelHint')}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          </section>

          {/* ─── Output column ───────────────────────────────────── */}
          <section
            aria-label={t('orchestrationShell.outputColumnLabel')}
            aria-live="polite"
            aria-atomic="false"
            className="flex min-w-0 flex-col gap-3"
          >
            {showSkeleton ? (
              <Card>
                <CardContent className="space-y-3 p-4 sm:p-5">
                  <LoadingState
                    variant={LoadingStateVariant.Card}
                    rows={1}
                    label={t('orchestrationShell.runningLabel')}
                  />
                  <p className="text-muted-foreground text-center text-xs">
                    {t('orchestrationShell.runningLabel')}
                  </p>
                </CardContent>
              </Card>
            ) : null}

            {showProgress ? (
              <Card>
                <CardContent className="space-y-4 p-4 sm:p-5">
                  <div className="text-primary flex items-center gap-2 text-xs font-semibold tracking-[0.18em] uppercase">
                    <Sparkles className="h-3.5 w-3.5" />
                    {t('orchestrationShell.progressTitle')}
                  </div>
                  <OrchestrationStageTimeline stages={stages} t={t} />
                </CardContent>
              </Card>
            ) : null}

            {/* The run's work log, the one chat shows (rules/59): big files read in parts, long
                answers written in parts. Open while the run is pending, collapsed once it is done. */}
            <NarrationLog entries={narration ?? []} isLive={isPending} t={t} />

            {/* A platform tool can ask while the run waits: connect it, or allow this action. */}
            {isPending ? <PluginPromptsHost conversationId={conversationId} /> : null}

            {limitNotice === null ? null : (
              <div
                ref={limitNoticeRef}
                role="group"
                aria-label={t(limitNotice.titleKey)}
                tabIndex={-1}
                className="focus-visible:ring-ring scroll-m-4 rounded-lg focus-visible:ring-2 focus-visible:outline-none"
              >
                <ChatLimitNoticeCard notice={limitNotice} />
              </div>
            )}

            {hasError && limitNotice === null ? (
              <Alert
                variant={AlertVariant.Error}
                title={t('orchestrationShell.errorTitle')}
                description={errorMessage ?? ''}
              />
            ) : null}

            {hasResult ? <div className="min-w-0 space-y-3">{resultSlot}</div> : null}

            {showEmpty ? <div>{emptySlot}</div> : null}
          </section>
        </div>
      </div>
      {/* The box before a Deep research send, once for all nine labs (rules/59). */}
      {composer?.deepResearchGate.open === true ? (
        <DeepResearchGateDialogLazy {...composer.deepResearchGate} />
      ) : null}
    </ComposerDropzone>
  );
}
