import {
  AlertTriangle,
  ArrowUpCircle,
  Brain,
  FileText,
  RefreshCw,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { memo } from 'react';

import { AnswerExpandDialog } from '@/components/chat/answer-expand-dialog';
import { AnswerExportMenu } from '@/components/chat/answer-export-menu';
import { AnswerSegments } from '@/components/chat/answer-segments';
import { ArchiveResultNotice } from '@/components/chat/archive-result-notice';
import { AttachmentDeliveryChip } from '@/components/chat/attachments/attachment-delivery-chip';
import { BidiPlainText } from '@/components/chat/bidi-plain-text';
import { ContextReceiptButton } from '@/components/chat/context-receipt-button';
import { ContextSaveCard } from '@/components/chat/context-save-card';
import { CreditClampedNotice } from '@/components/chat/credit-clamped-notice';
import { CreditFallbackNotice } from '@/components/chat/credit-fallback-notice';
import { DeliveredFiles } from '@/components/chat/delivered-files';
import { EffortNoticeLine } from '@/components/chat/effort-notice-line';
import { FileDeleteCard } from '@/components/chat/file-delete-card';
import { FileGenerationBubble } from '@/components/chat/file-generation-bubble';
import { FileLimitNotice } from '@/components/chat/file-limit-notice';
import { FileSendCard } from '@/components/chat/file-send-card';
import { FileTransformNotice } from '@/components/chat/file-transform-notice';
import { ImageGenerationBubble } from '@/components/chat/image-generation-bubble';
import { ImageMaskRefusalNotice } from '@/components/chat/image-mask-refusal-notice';
import { IntentPickOverriddenNotice } from '@/components/chat/intent-pick-overridden-notice';
import { JudgeRefereeDetails } from '@/components/chat/judge-referee-details';
import { MediaGenerationCards } from '@/components/chat/media-generation-cards';
import { MessageAttachments } from '@/components/chat/message-attachments';
import { MessageBranchAction } from '@/components/chat/message-branch-action';
import { MessageEditAction } from '@/components/chat/message-edit-action';
import { MessagePluginRefs } from '@/components/chat/message-plugin-refs';
import { MessageProvenance } from '@/components/chat/message-provenance';
import { MessageQuotes } from '@/components/chat/message-quotes';
import { MessageReasoningPanel } from '@/components/chat/message-reasoning-panel';
import { MessageSaveAction } from '@/components/chat/message-save-action';
import { MessageSpeechAction } from '@/components/chat/message-speech-action';
import { MessageSpeechPlayer } from '@/components/chat/message-speech-player';
import { NarrationLog } from '@/components/chat/narration-log';
import { OllamaToolTranscriptPanel } from '@/components/chat/ollama-tool-transcript-panel';
import { PickedModelFallbackNotice } from '@/components/chat/picked-model-fallback-notice';
import { PickedModelRecovery } from '@/components/chat/picked-model-recovery';
import { PlanFeatureNotice } from '@/components/chat/plan-feature-notice';
import { PluginCallTimeline } from '@/components/chat/plugin-call-timeline';
import { RegenerateWithModel } from '@/components/chat/regenerate-with-model';
import { ResearchRunDetails } from '@/components/chat/research-run-details';
import { ResearchTranscriptPanel } from '@/components/chat/research-transcript-panel';
import { RoutingTransparency } from '@/components/chat/routing-transparency';
import { ThreadContextInspector } from '@/components/chat/thread-context-inspector';
import { VideoGenerationBubble } from '@/components/chat/video-generation-bubble';
import { WhyThisModelPanel } from '@/components/chat/why-this-model-panel';
import { WorkflowBadge } from '@/components/chat/workflow-badge';
import { CopyButton } from '@/components/common/copy-button';
import { DeepResearchBubbleLazy } from '@/components/research/deep/chat/deep-research-bubble.lazy';
import { DeepResearchSuggestionCardLazy } from '@/components/research/deep/chat/deep-research-suggestion-card.lazy';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { VideoProjectPlannedReply } from '@/components/video-project/video-project-planned-reply';
import { MESSAGE_ROLE_LABEL_KEYS } from '@/constants';
import { ComponentSize, MessageFeedback, MessageRole, RoutingMode } from '@/enums';
import { useTranslation } from '@/lib/i18n';
import { MarkdownRenderer } from '@/lib/markdown';
import { cn } from '@/lib/utils';
import type { MessageBubbleProps, OllamaToolTranscript, ResearchTranscript } from '@/types';
import {
  formatShortDateTime,
  getJudgeReviewFromMessage,
  citationsOfMessage,
  contextSaveOfMessage,
  getStoredReasoning,
  quotesOfMessage,
  resolveFileDelivery,
} from '@/utilities';
import { readAnswerSegments } from '@/utilities/answer-segments.utility';
import { readArchiveResult } from '@/utilities/archive-result.utility';
import { resolveStoredErrorMessage } from '@/utilities/chat-stream-error.utility';
import {
  readDeepResearchJobId,
  readDeepResearchSuggestion,
} from '@/utilities/deep-research-chat.utility';
import { readDeliveredFileIds } from '@/utilities/delivered-files.utility';
import { readFileDelete } from '@/utilities/file-delete-request.utility';
import { readFileLimit } from '@/utilities/file-limit.utility';
import { readFileReplyText } from '@/utilities/file-reply-text.utility';
import { readFileSend } from '@/utilities/file-send.utility';
import { readFileTransform } from '@/utilities/file-transform.utility';
import {
  readImageMaskRefusal,
  readImageRefusalMax,
  readMediaContentRefusal,
  readRefusalAfterResult,
} from '@/utilities/image-mask-refusal.utility';
import { readMediaGenerations } from '@/utilities/media-generation.utility';
import {
  describeAnsweringModel,
  isInternalProvider,
} from '@/utilities/message-model-label.utility';
import { asksForSpokenReply } from '@/utilities/message-speech-request.utility';
import { getStoredNarration, withoutPlannerLine } from '@/utilities/narration.utility';
import {
  offersPickedModelRecovery,
  readCreditFallback,
  readIntentPickOverridden,
  readPickedModelFallback,
  readSuggestedModels,
} from '@/utilities/picked-model-fallback.utility';
import { readPlanFeatureRefusal } from '@/utilities/plan-feature-refusal.utility';
import {
  readPluginCalls,
  readPluginNotices,
  readPluginRefs,
} from '@/utilities/plugin-call.utility';
import { describeResearchBadge } from '@/utilities/research-run.utility';
import { describeRoute } from '@/utilities/route-label.utility';
import { readVendorToolTranscript } from '@/utilities/vendor-tool-sources.utility';
import { readPlannedVideoId } from '@/utilities/video-project-planned.utility';

function MessageBubbleBase({
  message,
  routingDecision,
  onFeedback,
  onRegenerate,
  onRerunStarted,
}: MessageBubbleProps) {
  const { t, locale } = useTranslation();
  const isUser = message.role === MessageRole.USER;
  const roleLabel = t(MESSAGE_ROLE_LABEL_KEYS[message.role]);
  const metadata = message.metadata as Record<string, unknown> | null;
  const routeRoadmap = metadata?.['routeRoadmap'] as
    | {
        routerModel?: string | null;
        research?: { workflow?: string | null; itemCount?: number } | null;
        finalProvider?: string | null;
        finalModel?: string | null;
      }
    | undefined;
  const displayedProvider = routeRoadmap?.finalProvider ?? message.provider;
  const displayedModel = routeRoadmap?.finalModel ?? message.model;
  const providerModel = describeAnsweringModel(displayedProvider, displayedModel, t);
  const routerModel =
    typeof routeRoadmap?.routerModel === 'string' ? routeRoadmap.routerModel : null;
  const routeSummary =
    message.routingMode === RoutingMode.AUTO &&
    routerModel &&
    !isInternalProvider(displayedProvider)
      ? describeRoute(routerModel, displayedModel ?? t('codeLabels.messageDetails.unknown'), t)
      : null;
  const researchSummary = routeRoadmap?.research;
  const researchBadgeLabel = describeResearchBadge(researchSummary, t);
  const memoryCount = typeof metadata?.['memoryCount'] === 'number' ? metadata['memoryCount'] : 0;
  const quotes = isUser ? quotesOfMessage(metadata) : [];
  // Plugins this turn mentioned (user) / used (assistant), straight from what was stored.
  const pluginRefs = isUser ? readPluginRefs(metadata) : [];
  const pluginCalls = isUser ? [] : readPluginCalls(metadata);
  const mediaGenerations = isUser ? [] : readMediaGenerations(metadata);
  const answerSegments = isUser ? [] : readAnswerSegments(metadata);
  const pluginNotices = isUser ? [] : readPluginNotices(metadata);
  const citations = isUser ? undefined : citationsOfMessage(metadata);
  const contextSave = isUser ? null : contextSaveOfMessage(metadata);
  const contextFileIds = Array.isArray(metadata?.['fileIds'])
    ? (metadata['fileIds'] as string[])
    : [];
  const isImageGeneration = metadata?.['type'] === 'image_generation';
  const imageGenerationId =
    typeof metadata?.['generationId'] === 'string' ? metadata['generationId'] : undefined;
  const isVideoGeneration = metadata?.['type'] === 'video_generation';
  const videoGenerationId =
    typeof metadata?.['generationId'] === 'string' && isVideoGeneration
      ? metadata['generationId']
      : undefined;
  const isFileGeneration = metadata?.['type'] === 'file_generation';
  // Deep research (ADR-307): the message carries the job id; the card reads the job, so it survives a reload.
  const deepResearchJobId = isUser ? null : readDeepResearchJobId(metadata);
  const deepResearchSuggestion = isUser ? null : readDeepResearchSuggestion(metadata);
  const fileLimit = readFileLimit(metadata);
  const planFeatureRefusal = readPlanFeatureRefusal(metadata);
  const imageMaskRefusal = readImageMaskRefusal(metadata);
  const mediaContentRefusal = isUser ? null : readMediaContentRefusal(metadata);
  const archiveResult = isUser ? null : readArchiveResult(metadata);
  const deliveredFileIds = isUser ? [] : readDeliveredFileIds(metadata);
  const fileTransform = isUser ? null : readFileTransform(metadata);
  const fileDelete = isUser ? null : readFileDelete(metadata);
  const fileSend = isUser ? null : readFileSend(metadata);
  const fileReplyText = isUser ? null : readFileReplyText(metadata, message.content);
  // These cards say everything the stored text says, in the reader's language.
  const replacesText =
    fileDelete !== null ||
    fileSend !== null ||
    fileLimit !== null ||
    planFeatureRefusal !== null ||
    imageMaskRefusal !== null ||
    archiveResult !== null;
  const isNotice = replacesText || fileTransform !== null;
  const fileGenerationId =
    typeof metadata?.['generationId'] === 'string' && isFileGeneration
      ? metadata['generationId']
      : undefined;
  const hasVisibleAssistantContent = message.content.trim().length > 0;
  const storedErrorText = resolveStoredErrorMessage(metadata, t);
  const pickedModelFallback = isUser ? null : readPickedModelFallback(metadata);
  const creditFallback = isUser ? null : readCreditFallback(metadata);
  const intentPickOverridden = isUser ? null : readIntentPickOverridden(metadata);
  const showPickedModelRecovery =
    !isUser &&
    onRegenerate !== undefined &&
    offersPickedModelRecovery(metadata, message.routingMode);
  const plannedVideoId = readPlannedVideoId(mediaGenerations, message.content);
  const isSpeechRequested = !isUser && asksForSpokenReply(metadata, mediaGenerations);
  // chat-service stores an English sentence for an answer with no text; the mark lets the app say it instead.
  const isEmptyAnswer = !isUser && metadata?.['emptyContent'] === true;
  const assistantContent =
    hasVisibleAssistantContent && !isEmptyAnswer ? (
      <VideoProjectPlannedReply projectId={plannedVideoId}>
        <MarkdownRenderer
          content={storedErrorText ?? message.content}
          citations={storedErrorText === null ? citations : undefined}
        />
      </VideoProjectPlannedReply>
    ) : (
      <p className="text-muted-foreground whitespace-pre-wrap">{t('chat.noVisibleAnswer')}</p>
    );
  const storedReasoning = getStoredReasoning(message);
  const storedNarration = isUser ? [] : getStoredNarration(message.metadata);
  // A reply the platform wrote for a file never opens with the research planner's "I can answer directly".
  const shownNarration = isInternalProvider(message.provider)
    ? withoutPlannerLine(storedNarration)
    : storedNarration;
  // What actually reached the model per attachment (`metadata.fileDelivery`,
  // written by chat-service on single-chat turns too). Empty = no chip.
  const fileDelivery = isUser ? [] : resolveFileDelivery(message);
  const judgeReview = getJudgeReviewFromMessage(message);
  const judgeDecision = judgeReview?.judgeDecision ?? null;
  const workflow = typeof metadata?.['workflow'] === 'string' ? metadata['workflow'] : null;
  const workflowReason =
    typeof metadata?.['workflowReason'] === 'string' ? metadata['workflowReason'] : null;
  const searchFirstMeta =
    typeof metadata?.['searchFirst'] === 'object' && metadata['searchFirst'] !== null
      ? (metadata['searchFirst'] as {
          applied: boolean;
          resultCount: number;
          runId: string | null;
          warning: string | null;
        })
      : undefined;
  const isTruncatedAtContextLimit = metadata?.['truncatedAtContextLimit'] === true;
  // chat-service persists this on the assistant row so the notice survives a
  // refresh — the live SSE frame is long gone by then, and a short answer with
  // no explanation reads as the model being bad rather than the wallet running low.
  const isPaygClamped = metadata?.['paygClamped'] === true;
  const toolTranscript =
    typeof metadata?.['toolTranscript'] === 'object' && metadata['toolTranscript'] !== null
      ? (metadata['toolTranscript'] as OllamaToolTranscript)
      : null;
  const ownResearchTranscript =
    typeof metadata?.['researchTranscript'] === 'object' && metadata['researchTranscript'] !== null
      ? (metadata['researchTranscript'] as ResearchTranscript)
      : null;
  // The provider's own search and fetch tools cite their pages in the same badge (never both: the vendor
  // does not search again when our own search already ran).
  const researchTranscript = ownResearchTranscript ?? readVendorToolTranscript(metadata);

  const handleFeedback = (value: MessageFeedback): void => {
    if (!onFeedback) {
      return;
    }
    onFeedback(message.id, message.feedback === value ? null : value);
  };

  return (
    <div
      className={cn('group/bubble flex w-full min-w-0', isUser ? 'justify-end' : 'justify-start')}
    >
      <div
        className={cn(
          'flex min-w-0 flex-col gap-1',
          isUser ? 'max-w-[88%] items-end sm:max-w-[80%]' : 'max-w-full items-start sm:max-w-[85%]',
        )}
      >
        <div className={cn('flex items-center gap-2', isUser ? 'self-end' : 'self-start')}>
          <span className="text-muted-foreground text-xs">{roleLabel}</span>
          {/* `text-muted-foreground/60` at `md:opacity-60` stacked to roughly a
              third of full opacity, which Lighthouse flagged as failing
              contrast. Timestamps are quiet by being SMALL, not by being
              faint — dimming text below the contrast floor makes it
              decoration that still has to be read. */}
          <span className="text-muted-foreground touch:text-xs text-[10px]">
            {formatShortDateTime(message.createdAt, locale)}
          </span>
        </div>

        {!isUser && isTruncatedAtContextLimit ? (
          <div
            role="alert"
            className="border-warning/40 bg-warning-surface text-warning flex w-full items-start gap-2 rounded-md border px-3 py-2 text-xs"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col gap-0.5">
              <span className="font-semibold">{t('chat.truncated.title')}</span>
              <span className="text-warning/90">{t('chat.truncated.body')}</span>
            </div>
          </div>
        ) : null}

        {!isUser && isPaygClamped ? <CreditClampedNotice t={t} /> : null}

        {/* Credit (or free requests) ran out, so an included model answered. */}
        {creditFallback === null ? null : (
          <CreditFallbackNotice
            info={creditFallback}
            answeredModel={message.model ?? 'unknown'}
            t={t}
          />
        )}

        {/* A substitute answered because the model the user picked failed. */}
        {pickedModelFallback === null ? null : (
          <PickedModelFallbackNotice
            info={pickedModelFallback}
            answeredModel={message.model ?? 'unknown'}
            t={t}
          />
        )}

        {/* The picked model only makes media, so a chat model answered in text. */}
        {intentPickOverridden === null ? null : (
          <IntentPickOverriddenNotice info={intentPickOverridden} t={t} />
        )}

        {/* The work log that led to this answer, ABOVE it and outside it: the
            answer stays its own bubble, and the log is collapsed so it never
            stands between the reader and the reply. */}
        {shownNarration.length > 0 ? (
          <div className="w-full min-w-0">
            <NarrationLog entries={shownNarration} isLive={false} t={t} />
          </div>
        ) : null}

        {/* The plugins the answer used, above it and outside it, like the work log. */}
        <PluginCallTimeline calls={pluginCalls} notices={pluginNotices} />

        {/* What this turn replies to, above it and outside the coloured
            bubble so the quoted words keep their contrast. */}
        <MessageQuotes quotes={quotes} label={t('chat.quote.repliedTo')} />
        <MessagePluginRefs refs={pluginRefs} />

        {/* What the model said between tool calls, before its final answer. */}
        <AnswerSegments segments={answerSegments} />
        {isUser ? null : <EffortNoticeLine metadata={metadata ?? null} />}

        {/* data-quote-source-id: a selection inside this element can be quoted
            into the composer with this message as its source (Batch 2). */}
        <div
          data-quote-source-id={message.id}
          className={cn(
            'max-w-full min-w-0 overflow-hidden rounded-lg px-4 py-2.5 text-sm transition-colors',
            isUser
              ? 'bg-primary text-primary-foreground'
              : 'bg-muted text-foreground group-hover/bubble:bg-card/80',
          )}
        >
          {isUser ? (
            <>
              {/* An attachment-only message is stored with no text; it shows
                  its attachments alone rather than an empty line. */}
              {message.content.length > 0 ? <BidiPlainText content={message.content} /> : null}
              {contextFileIds.length > 0 ? <MessageAttachments fileIds={contextFileIds} /> : null}
            </>
          ) : null}
          {fileReplyText === null || replacesText ? null : (
            <BidiPlainText content={fileReplyText} />
          )}
          {!isUser && isImageGeneration && imageGenerationId ? (
            <ImageGenerationBubble
              generationId={imageGenerationId}
              prompt={message.content}
              isAutoMode={message.routingMode === RoutingMode.AUTO}
            />
          ) : null}
          {!isUser && isVideoGeneration && videoGenerationId ? (
            <VideoGenerationBubble generationId={videoGenerationId} prompt={message.content} />
          ) : null}
          {!isUser && isFileGeneration && fileGenerationId ? (
            <FileGenerationBubble
              generationId={fileGenerationId}
              onRegenerate={onRegenerate ? () => onRegenerate(message.id) : undefined}
            />
          ) : null}
          {archiveResult === null ? null : <ArchiveResultNotice result={archiveResult} />}
          {deliveredFileIds.length > 0 ? (
            <DeliveredFiles
              files={deliveredFileIds.map((fileId) => ({ fileId, filename: null }))}
            />
          ) : null}
          {fileTransform === null ? null : (
            <FileTransformNotice view={fileTransform} messageId={message.id} />
          )}
          {fileDelete === null ? null : (
            <FileDeleteCard
              request={fileDelete}
              messageId={message.id}
              threadId={message.threadId}
            />
          )}
          {fileSend === null ? null : (
            <FileSendCard request={{ ...fileSend, requestId: message.id }} />
          )}
          {!isUser && fileLimit !== null ? <FileLimitNotice {...fileLimit} /> : null}
          {!isUser && imageMaskRefusal !== null ? (
            <ImageMaskRefusalNotice
              code={imageMaskRefusal}
              max={readImageRefusalMax(metadata)}
              afterResult={readRefusalAfterResult(metadata)}
            />
          ) : null}
          {!isUser && planFeatureRefusal !== null ? (
            <PlanFeatureNotice feature={planFeatureRefusal} />
          ) : null}
          {deepResearchJobId === null ? null : (
            <DeepResearchBubbleLazy
              jobId={deepResearchJobId}
              message={message}
              hasReport={hasVisibleAssistantContent}
            />
          )}
          {!isUser &&
          !isImageGeneration &&
          !isVideoGeneration &&
          !isFileGeneration &&
          !isNotice &&
          fileReplyText === null &&
          (deepResearchJobId === null || hasVisibleAssistantContent)
            ? assistantContent
            : null}
          {/* Media the chat model made with a tool: cards under its reply. */}
          {mediaGenerations.length > 0 ? <MediaGenerationCards items={mediaGenerations} /> : null}
          {/* A lab answer whose media was refused: the answer stays, the reason goes under it. */}
          {mediaContentRefusal === null ? null : (
            <ImageMaskRefusalNotice
              code={mediaContentRefusal}
              afterResult={readRefusalAfterResult(metadata)}
            />
          )}
          {/* Every model failed: one-click retries + the model picker. */}
          {showPickedModelRecovery && onRegenerate !== undefined ? (
            <PickedModelRecovery
              suggested={readSuggestedModels(metadata)}
              failedProvider={message.provider ?? null}
              failedModel={message.model ?? null}
              onPick={(choice) => onRegenerate(message.id, choice)}
            />
          ) : null}
          {/* What a "remember this / add to context" turn saved (ADR-134). */}
          {contextSave === null ? null : (
            <ContextSaveCard
              messageId={message.id}
              threadId={message.threadId}
              record={contextSave}
            />
          )}
          {/* Below the answer, not above it: the reasoning is how the reply was
              reached, and a reader wants the reply first. */}
          {storedReasoning === null ? null : <MessageReasoningPanel reasoning={storedReasoning} />}
        </div>

        {deepResearchSuggestion === null ? null : (
          <DeepResearchSuggestionCardLazy message={message} suggestion={deepResearchSuggestion} />
        )}

        {isUser && message.content.trim().length > 0 ? (
          <div
            data-tour="message-user-actions"
            className="flex items-center gap-1 self-end transition-opacity md:opacity-0 md:group-hover/bubble:opacity-100 md:focus-within:opacity-100"
          >
            <CopyButton
              text={message.content}
              size={ComponentSize.SM}
              label={t('chat.copyMessage')}
              className="text-muted-foreground h-7 w-7"
            />
            <MessageEditAction
              messageId={message.id}
              threadId={message.threadId}
              content={message.content}
              onRerunStarted={onRerunStarted}
            />
            <MessageBranchAction threadId={message.threadId} messageId={message.id} />
          </div>
        ) : null}

        {fileDelivery.length > 0 ? (
          <AttachmentDeliveryChip delivery={fileDelivery} showDetails />
        ) : null}

        {!isUser && toolTranscript !== null ? (
          <OllamaToolTranscriptPanel transcript={toolTranscript} />
        ) : null}
        {!isUser && researchTranscript !== null ? (
          <ResearchTranscriptPanel transcript={researchTranscript} />
        ) : null}

        {!isUser &&
        (providerModel ||
          routeSummary ||
          researchBadgeLabel ||
          workflow ||
          judgeDecision ||
          memoryCount > 0 ||
          contextFileIds.length > 0) ? (
          <div data-tour="message-meta" className="flex max-w-full flex-wrap items-center gap-1.5">
            {providerModel ? (
              <Badge variant="outline" className="max-w-full min-w-0 text-xs break-words">
                {providerModel}
              </Badge>
            ) : null}
            {routeSummary ? (
              <Badge variant="outline" className="max-w-full min-w-0 text-xs break-words">
                {routeSummary}
              </Badge>
            ) : null}
            {researchBadgeLabel ? (
              <Badge variant="outline" className="max-w-full min-w-0 text-xs break-words">
                {researchBadgeLabel}
              </Badge>
            ) : null}
            <WorkflowBadge
              workflow={workflow}
              reason={workflowReason}
              searchFirst={searchFirstMeta}
            />
            {judgeDecision === 'ACCEPT' ? (
              <Badge variant="success" className="gap-1 text-xs">
                <ShieldCheck className="h-3 w-3" />
                {t('chat.judgeVerified')}
              </Badge>
            ) : null}
            {judgeDecision === 'REVISE' ? (
              <Badge variant="warning" className="gap-1 text-xs">
                <RefreshCw className="h-3 w-3" />
                {t('chat.judgeRevised')}
              </Badge>
            ) : null}
            {judgeDecision === 'ESCALATE' ? (
              <Badge variant="info" className="gap-1 text-xs">
                <ArrowUpCircle className="h-3 w-3" />
                {t('chat.judgeEscalated')}
              </Badge>
            ) : null}
            {judgeDecision === 'UNAVAILABLE' ? (
              <Badge variant="outline" className="gap-1 text-xs">
                <AlertTriangle className="h-3 w-3" />
                {t('chat.judgeUnavailable')}
              </Badge>
            ) : null}
            {memoryCount > 0 ? (
              <Badge variant="secondary" className="gap-1 text-xs">
                <Brain className="h-3 w-3" />
                {memoryCount === 1
                  ? t('chat.oneMemory', { count: memoryCount })
                  : t('chat.manyMemories', { count: memoryCount })}
              </Badge>
            ) : null}
            {contextFileIds.length > 0 ? (
              <Badge
                variant="secondary"
                className="gap-1 text-xs"
                aria-label={`${t('nav.files')}: ${contextFileIds.length}`}
              >
                <FileText className="h-3 w-3" />
                {contextFileIds.length}
              </Badge>
            ) : null}
          </div>
        ) : null}

        {!isUser ? (
          <div
            data-tour="message-actions"
            className="flex flex-wrap items-center gap-1 transition-opacity md:opacity-0 md:group-hover/bubble:opacity-100 md:focus-within:opacity-100"
          >
            <ContextReceiptButton messageId={message.id} />
            {hasVisibleAssistantContent ? (
              <CopyButton
                text={message.content}
                size={ComponentSize.SM}
                label={t('chat.copyMessage')}
                className="text-muted-foreground h-7 w-7"
              />
            ) : null}
            {hasVisibleAssistantContent &&
            !isFileGeneration &&
            !isImageGeneration &&
            !isVideoGeneration &&
            !isNotice ? (
              <>
                <AnswerExpandDialog content={message.content} t={t} />
                <AnswerExportMenu content={message.content} t={t} />
                <MessageSpeechAction messageId={message.id} />
                <MessageSaveAction messageId={message.id} threadId={message.threadId} />
              </>
            ) : null}
            {onRegenerate ? (
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground h-7 w-7 p-0"
                onClick={() => onRegenerate(message.id)}
                aria-label={t('chat.regenerate')}
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            ) : null}
            {onRegenerate ? (
              <RegenerateWithModel onPick={(choice) => onRegenerate(message.id, choice)} />
            ) : null}
            <MessageBranchAction threadId={message.threadId} messageId={message.id} />
            {onFeedback ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn(
                    'h-7 w-7 p-0',
                    message.feedback === MessageFeedback.POSITIVE
                      ? 'text-primary'
                      : 'text-muted-foreground',
                  )}
                  onClick={() => handleFeedback(MessageFeedback.POSITIVE)}
                  aria-label={t('chat.feedbackPositive')}
                >
                  <ThumbsUp className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn(
                    'h-7 w-7 p-0',
                    message.feedback === MessageFeedback.NEGATIVE
                      ? 'text-destructive'
                      : 'text-muted-foreground',
                  )}
                  onClick={() => handleFeedback(MessageFeedback.NEGATIVE)}
                  aria-label={t('chat.feedbackNegative')}
                >
                  <ThumbsDown className="h-3.5 w-3.5" />
                </Button>
              </>
            ) : null}
          </div>
        ) : null}

        {/* Outside the hover-hidden row above, so an open player stays visible. */}
        {!isUser &&
        hasVisibleAssistantContent &&
        !isFileGeneration &&
        !isImageGeneration &&
        !isVideoGeneration &&
        !isNotice ? (
          <MessageSpeechPlayer messageId={message.id} isRequested={isSpeechRequested} />
        ) : null}

        {!isUser ? <WhyThisModelPanel message={message} /> : null}
        {!isUser ? <ThreadContextInspector messageId={message.id} /> : null}
        {!isUser && judgeDecision ? <JudgeRefereeDetails message={message} /> : null}
        {!isUser ? <ResearchRunDetails message={message} /> : null}
        {!isUser ? <MessageProvenance message={message} /> : null}
        {!isUser && routingDecision ? <RoutingTransparency decision={routingDecision} /> : null}
      </div>
    </div>
  );
}

export const MessageBubble = memo(MessageBubbleBase);
