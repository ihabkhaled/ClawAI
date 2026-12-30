'use client';

import { CheckCircle, Clock, Trophy, XCircle, Zap } from 'lucide-react';

import { AnswerSegments } from '@/components/chat/answer-segments';
import { AttachmentDeliveryChip } from '@/components/chat/attachments/attachment-delivery-chip';
import { BidiPlainText } from '@/components/chat/bidi-plain-text';
import { CompareJudgeBadges } from '@/components/chat/compare-judge-badges';
import { CompareResultActions } from '@/components/chat/compare-result-actions';
import { EffortNoticeLine } from '@/components/chat/effort-notice-line';
import { ImageMaskRefusalNotice } from '@/components/chat/image-mask-refusal-notice';
import { JudgeRefereeDetails } from '@/components/chat/judge-referee-details';
import { MediaGenerationCards } from '@/components/chat/media-generation-cards';
import { ResearchTranscriptPanel } from '@/components/chat/research-transcript-panel';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CompareJudgeState, CompareResultViewMode, ParallelModelStatus } from '@/enums';
import { useCompareResultCard } from '@/hooks/chat/use-compare-result-card';
import { useDisplayLocale } from '@/hooks/use-display-locale';
import { MarkdownRenderer } from '@/lib/markdown';
import { cn } from '@/lib/utils';
import type { CompareResultCardProps } from '@/types';
import { formatLatency, getLaneRanking } from '@/utilities';
import { readLaneAnswerSegments } from '@/utilities/answer-segments.utility';
import {
  readImageMaskRefusal,
  readImageRefusalMax,
  readRefusalAfterResult,
} from '@/utilities/image-mask-refusal.utility';
import { displayModelName } from '@/utilities/lane-live-text.utility';
import { readLaneMediaGenerations } from '@/utilities/media-generation.utility';
import { readLaneVendorToolTranscript } from '@/utilities/vendor-tool-sources.utility';

export function CompareResultCard({
  response,
  isFastest,
  isBest,
  t,
}: CompareResultCardProps): React.ReactElement {
  const locale = useDisplayLocale();
  const { viewMode, expanded, copied, toggleViewMode, setExpanded, copyContent, exportMarkdown } =
    useCompareResultCard(response, t);

  const isCompleted = response.status === ParallelModelStatus.COMPLETED;
  const isFailed = response.status === ParallelModelStatus.FAILED;
  const isTimeout = response.status === ParallelModelStatus.TIMEOUT;
  const totalTokens = (response.inputTokens ?? 0) + (response.outputTokens ?? 0);
  const judgeState = response.judgeState ?? CompareJudgeState.NONE;
  const laneMetadata = (response.message?.metadata ?? null) as Record<string, unknown> | null;
  // The stored text of a refused lane is an English fallback: the translated notice replaces it.
  const refusal = readImageMaskRefusal(laneMetadata);
  // A timed-out lane's stored text is a server fallback: the translated line replaces it.
  const mediaGenerations = readLaneMediaGenerations(response);
  // A picture model writes nothing of its own: its stored text is a server placeholder beside the card.
  const isPictureLane = response.provider.startsWith('IMAGE_') && mediaGenerations.length > 0;
  const hasContent =
    !isFailed && !isTimeout && !isPictureLane && refusal === null && response.content.length > 0;
  const judgeMessage = response.message;
  const hasJudgeDetails =
    response.judgeReview?.judgeDialogAvailable === true && judgeMessage !== undefined;
  const isMarkdown = viewMode === CompareResultViewMode.MARKDOWN;
  const vendorTranscript = readLaneVendorToolTranscript(response);

  return (
    <Card
      className={cn(
        'flex flex-col',
        isFastest && 'border-success/40',
        isBest && 'border-warning/40',
        isFailed && 'border-destructive/30',
        isTimeout && 'border-warning/30',
      )}
    >
      <CardHeader className="shrink-0 pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-medium break-all">{displayModelName(response.model)}</p>
            <Badge variant="outline" className="mt-1 text-xs">
              {response.provider}
            </Badge>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {isFastest ? (
              <Badge className="bg-success/10 text-success gap-1 text-xs">
                <Zap className="h-3 w-3" />
                {t('compare.fastest')}
              </Badge>
            ) : null}
            {isBest ? (
              <Badge className="bg-warning/10 text-warning gap-1 text-xs">
                <Trophy className="h-3 w-3" />
                {t('compare.bestResponse')}
              </Badge>
            ) : null}
            {isCompleted ? <CheckCircle className="text-success h-4 w-4" /> : null}
            {isFailed ? <XCircle className="text-destructive h-4 w-4" /> : null}
            {isTimeout ? <Clock className="text-warning h-4 w-4" /> : null}
          </div>
        </div>

        <div className="text-muted-foreground mt-1 flex flex-wrap gap-2 text-xs">
          {isCompleted ? (
            <span>
              {t('compare.latency')}: {formatLatency(response.latencyMs, locale)}
            </span>
          ) : null}
          {isFailed ? <span className="text-destructive">{t('compare.failed')}</span> : null}
          {isTimeout ? <span className="text-warning">{t('compare.timeout')}</span> : null}
          {totalTokens > 0 ? (
            <span>
              {t('compare.tokens')}: {totalTokens.toLocaleString()}
            </span>
          ) : null}
          <CompareJudgeBadges
            judgeState={judgeState}
            ranking={getLaneRanking(response)}
            scaleMax={response.compareJudge?.scale.max}
            t={t}
          />
          {response.attachmentDelivery && response.attachmentDelivery.length > 0 ? (
            <AttachmentDeliveryChip delivery={response.attachmentDelivery} />
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="flex-1">
        {isFailed && response.errorMessage ? (
          <p className="text-destructive text-sm">{response.errorMessage}</p>
        ) : null}
        {isTimeout ? (
          <p className="text-muted-foreground mb-2 text-sm">{t('compare.timeoutNotice')}</p>
        ) : null}
        {!isFailed && !isTimeout && response.content.length === 0 ? (
          <p className="text-muted-foreground text-sm italic">{t('compare.noContent')}</p>
        ) : null}
        {/* Same actions as the footer, repeated ABOVE the output. With two
         * panels side by side the response body scrolls independently, so the
         * footer controls can sit a long way from where the user is reading —
         * expand in particular needs to be reachable without scrolling first. */}
        {hasContent ? (
          <CompareResultActions
            isMarkdown={isMarkdown}
            copied={copied}
            onToggleViewMode={toggleViewMode}
            onCopy={copyContent}
            onExport={exportMarkdown}
            onExpand={() => setExpanded(true)}
            className="border-border/60 mb-2 border-b pb-2"
            t={t}
          />
        ) : null}
        {/* What the lane's model said between tool calls, before its final text. */}
        <AnswerSegments
          segments={readLaneAnswerSegments(response)}
          className="mb-2 max-h-48 overflow-y-auto"
        />
        {refusal === null ? null : (
          <ImageMaskRefusalNotice
            code={refusal}
            max={readImageRefusalMax(laneMetadata)}
            afterResult={readRefusalAfterResult(laneMetadata)}
          />
        )}
        {hasContent ? (
          <div className="max-h-96 overflow-y-auto">
            {isMarkdown ? (
              <div className="prose prose-sm dark:prose-invert max-w-none">
                <MarkdownRenderer content={response.content} />
              </div>
            ) : (
              <BidiPlainText content={response.content} className="font-mono text-sm" />
            )}
          </div>
        ) : null}
        {/* Media this lane's model made with a media tool: image, video cards under its text. */}
        {mediaGenerations.length > 0 ? <MediaGenerationCards items={mediaGenerations} /> : null}
        <EffortNoticeLine metadata={laneMetadata} />
        {/* Pages this lane's provider cited with its own search or fetch tool: the same badge as normal chat. */}
        {vendorTranscript === null ? null : (
          <ResearchTranscriptPanel transcript={vendorTranscript} />
        )}
        {hasJudgeDetails && judgeMessage ? (
          <div className="border-border/60 mt-4 border-t pt-3">
            <JudgeRefereeDetails message={judgeMessage} />
          </div>
        ) : null}
      </CardContent>

      {hasContent ? (
        <CardFooter className="shrink-0 pt-2">
          <CompareResultActions
            isMarkdown={isMarkdown}
            copied={copied}
            onToggleViewMode={toggleViewMode}
            onCopy={copyContent}
            onExport={exportMarkdown}
            onExpand={() => setExpanded(true)}
            t={t}
          />
        </CardFooter>
      ) : null}

      <Dialog open={expanded} onOpenChange={setExpanded}>
        {/* DialogContent ships with flex flex-col + max-h-[90vh] + overflow-hidden
            defaults; body needs min-h-0 + flex-1 + overflow-y-auto to scroll. */}
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <span>{displayModelName(response.model)}</span>
              <Badge variant="outline" className="text-xs">
                {response.provider}
              </Badge>
              <span className="text-muted-foreground text-sm font-normal">
                {t('compare.fullOutput')}
              </span>
            </DialogTitle>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {isMarkdown ? (
              <div className="prose prose-sm dark:prose-invert max-w-none">
                <MarkdownRenderer content={response.content} />
              </div>
            ) : (
              <BidiPlainText content={response.content} className="font-mono text-sm" />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
