import { FileCompletedState } from '@/components/chat/file-completed-state';
import { FileErrorState } from '@/components/chat/file-error-state';
import { FileExpiredState } from '@/components/chat/file-expired-state';
import { FileLoadingState } from '@/components/chat/file-loading-state';
import { FileStalledState } from '@/components/chat/file-stalled-state';
import { FileGenerationStatus } from '@/enums';
import { FileWatchProblem } from '@/enums/file-watch-problem.enum';
import { useFileGenerationBubble } from '@/hooks/chat/use-file-generation-bubble';
import { useTranslation } from '@/lib/i18n';
import type { FileGenerationBubbleProps } from '@/types';
import { getFileStatusLabel, isInProgressFileStatus } from '@/utilities';
import { fileErrorDetail, isRetryableFileError } from '@/utilities/file-card.utility';
import { fileProjectIssues, fileResultNotes } from '@/utilities/file-result-notes.utility';

/**
 * A generated file as it lives in the chat: progress, then a download that is
 * good for one hour, then a rebuild (free, same file) or a regenerate (the AI
 * again). It persists with the message, so it survives a refresh.
 */
export function FileGenerationBubble({
  generationId,
  onRegenerate,
}: FileGenerationBubbleProps): React.ReactElement {
  const { t, locale } = useTranslation();
  const view = useFileGenerationBubble(generationId);
  const { generation, asset } = view;
  const filename = generation?.filename ?? 'download';
  const isCompleted = generation?.status === FileGenerationStatus.COMPLETED;
  const isInProgress = !generation || isInProgressFileStatus(generation.status);
  const isFailed =
    generation?.status === FileGenerationStatus.FAILED ||
    generation?.status === FileGenerationStatus.TIMED_OUT;
  const actionError =
    view.actionErrorCode === null
      ? null
      : fileErrorDetail(view.actionErrorCode, view.actionErrorParams, generationId, t, locale);

  return (
    <div className="my-2">
      {isInProgress && view.problem === null ? (
        <FileLoadingState
          status={getFileStatusLabel(generation?.status, t)}
          format={generation?.format}
        />
      ) : null}
      {isInProgress && view.problem !== null ? (
        <FileStalledState
          message={t(`chat.fileCard.${view.problem}`)}
          onCheckAgain={view.problem === FileWatchProblem.STALLED ? view.checkAgain : undefined}
        />
      ) : null}
      {isFailed ? (
        <FileErrorState
          status={getFileStatusLabel(generation.status, t)}
          detail={
            actionError ??
            fileErrorDetail(
              generation.errorCode ??
                (generation.status === FileGenerationStatus.TIMED_OUT ? 'TIMEOUT' : null),
              generation.errorParams,
              generationId,
              t,
              locale,
            )
          }
          notes={fileProjectIssues(generation.resultInfo, locale, t)}
          isRetrying={view.isRetrying}
          onRetry={isRetryableFileError(generation.errorCode) ? view.retry : undefined}
        />
      ) : null}
      {generation?.status === FileGenerationStatus.CANCELLED ? (
        <div className="border-border rounded-xl border p-4">
          <div className="text-muted-foreground text-sm font-medium">
            {t('chat.fileGenerationCancelled')}
          </div>
        </div>
      ) : null}
      {isCompleted && asset && !view.expired ? (
        <FileCompletedState
          filename={filename}
          title={generation.title ?? null}
          description={generation.description ?? null}
          format={generation.format}
          sizeBytes={asset.sizeBytes}
          minutesLeft={view.minutesLeft}
          isDownloading={view.isDownloading}
          downloadFailed={view.downloadFailed}
          onDownload={view.download}
          mimeType={asset.mimeType}
          lossNotes={generation.lossNotes}
          notes={fileResultNotes(generation.resultInfo, locale, t)}
        />
      ) : null}
      {isCompleted && asset && view.expired ? (
        <FileExpiredState
          filename={filename}
          format={generation.format}
          isRebuilding={view.isRebuilding}
          onRebuild={view.rebuild}
          onRegenerate={onRegenerate}
          errorText={actionError}
          canRebuild={view.actionErrorCode !== 'FILE_CONTENT_UNAVAILABLE'}
        />
      ) : null}
    </div>
  );
}
