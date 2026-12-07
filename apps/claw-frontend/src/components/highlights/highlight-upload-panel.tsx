'use client';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { UploadProgressIndicator } from '@/components/files/upload-progress-indicator';
import { Button } from '@/components/ui/button';
import {
  HIGHLIGHT_UPLOAD_PAUSABLE_PHASES,
  HIGHLIGHT_UPLOAD_STOPPABLE_PHASES,
} from '@/constants/highlight-upload-state.constants';
import { HIGHLIGHT_UPLOAD_ACCEPT } from '@/constants/highlight-upload.constants';
import { HighlightUploadPhase } from '@/enums/highlight.enum';
import { useHighlightUploadPanel } from '@/hooks/highlights/use-highlight-upload-panel';
import type { HighlightUploadPanelProps } from '@/types/highlight-upload.types';
import {
  formatHighlightKeptUntil,
  highlightUploadStatusText,
} from '@/utilities/highlight-upload-message.utility';
import { formatHighlightUploadBytes } from '@/utilities/highlight-upload.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/**
 * Step 1, "Upload a file" (ADR-254): a picker and a drop zone, the plan's longest video and the
 * largest file before and after choosing, progress, pause, resume, stop and retry. A refusal is shown
 * by its code as a sentence about a file. The chosen file's name is shown here only and is never sent.
 */
export function HighlightUploadPanel({
  upload,
  t,
  maxSeconds,
  maxBytes,
}: HighlightUploadPanelProps): React.ReactElement {
  const panel = useHighlightUploadPanel(upload);
  const { phase } = upload;
  const isNeedsFile = phase === HighlightUploadPhase.NEEDS_FILE;
  const isFailed = phase === HighlightUploadPhase.FAILED;
  const isStoppable = HIGHLIGHT_UPLOAD_STOPPABLE_PHASES.has(phase);
  const hasDropZone = phase === HighlightUploadPhase.IDLE || isFailed || isNeedsFile;
  const hasStatusLine = isStoppable && !isNeedsFile && phase !== HighlightUploadPhase.UPLOADING;
  const hasProgress =
    phase === HighlightUploadPhase.UPLOADING ||
    phase === HighlightUploadPhase.PAUSED ||
    phase === HighlightUploadPhase.WAITING;
  const limits = [
    maxSeconds === null
      ? null
      : t('highlights.upload.limitLength', { minutes: Math.floor(maxSeconds / 60) }),
    maxBytes === null
      ? null
      : t('highlights.upload.limitSize', { size: formatHighlightUploadBytes(maxBytes) }),
  ].filter((line): line is string => line !== null);

  return (
    <div className="flex flex-col gap-3" data-testid="highlight-upload-panel">
      <input
        ref={panel.inputRef}
        id="highlight-upload-input"
        type="file"
        accept={HIGHLIGHT_UPLOAD_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="highlight-upload-input"
        onChange={(event) => {
          panel.pick(event.target.files);
          // The same file may be chosen again after a failure.
          event.target.value = '';
        }}
      />
      {hasDropZone ? (
        <div
          className={`border-border flex flex-col items-center gap-3 rounded-lg border-2 border-dashed p-6 text-center transition-colors ${panel.isOver ? 'bg-accent' : 'bg-card'}`}
          data-testid="highlight-upload-drop"
          onDragOver={(event) => {
            event.preventDefault();
            panel.setIsOver(true);
          }}
          onDragLeave={() => panel.setIsOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            panel.setIsOver(false);
            panel.drop(event.dataTransfer);
          }}
        >
          <p className="text-sm font-medium">
            {t(isNeedsFile ? 'highlights.upload.needsFile' : 'highlights.upload.dropTitle')}
          </p>
          {isNeedsFile && upload.hasHandle ? (
            <Button type="button" onClick={upload.continueUpload}>
              {t('highlights.upload.continue')}
            </Button>
          ) : null}
          <Button type="button" onClick={panel.openPicker}>
            {t(isNeedsFile ? 'highlights.upload.chooseSame' : 'highlights.upload.choose')}
          </Button>
          <p className="text-muted-foreground text-xs">{t('highlights.upload.formats')}</p>
        </div>
      ) : null}
      {limits.length === 0 ? null : (
        <ul className="text-muted-foreground list-none space-y-1 text-xs">
          {limits.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {upload.fileName === null ? null : (
        <p className="text-sm" data-testid="highlight-upload-file">
          <span className="text-muted-foreground">{t('highlights.upload.selected')} </span>
          <bdi dir={resolveTextDirection(upload.fileName)} className="font-medium break-all">
            {upload.fileName}
          </bdi>
          {upload.fileBytes === null ? null : (
            <span className="text-muted-foreground">
              {' · '}
              {formatHighlightUploadBytes(upload.fileBytes)}
            </span>
          )}
        </p>
      )}
      {hasStatusLine ? (
        <p role="status" className="text-muted-foreground text-sm">
          {highlightUploadStatusText({ phase, progress: upload.progress, percent: null }, t)}
        </p>
      ) : null}
      {upload.keptUntil === null ? null : (
        <p className="text-muted-foreground text-xs" data-testid="highlight-upload-kept-until">
          {t('highlights.upload.keptUntil', { time: formatHighlightKeptUntil(upload.keptUntil) })}
        </p>
      )}
      {upload.lengthUnchecked && isStoppable ? (
        <p className="text-muted-foreground text-xs">{t('highlights.upload.lengthUnchecked')}</p>
      ) : null}
      {hasProgress && upload.progress !== null ? (
        <UploadProgressIndicator progress={upload.progress} />
      ) : null}
      {upload.error === null ? null : (
        <p role="alert" className="text-destructive text-sm" data-testid="highlight-upload-error">
          {upload.error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {HIGHLIGHT_UPLOAD_PAUSABLE_PHASES.has(phase) ? (
          <Button type="button" variant="outline" onClick={upload.pause}>
            {t('highlights.upload.pause')}
          </Button>
        ) : null}
        {phase === HighlightUploadPhase.PAUSED ? (
          <Button type="button" onClick={upload.resume}>
            {t('highlights.upload.resume')}
          </Button>
        ) : null}
        {isStoppable ? (
          <Button type="button" variant="outline" onClick={() => panel.setConfirming(true)}>
            {t('highlights.upload.stop')}
          </Button>
        ) : null}
        {isFailed && upload.canRetry ? (
          <Button type="button" onClick={upload.retry}>
            {t('highlights.upload.retry')}
          </Button>
        ) : null}
        {phase === HighlightUploadPhase.READY || isFailed ? (
          <Button type="button" variant="outline" onClick={upload.reset}>
            {t('highlights.upload.another')}
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={panel.isConfirming}
        onOpenChange={panel.setConfirming}
        title={t('highlights.upload.stopTitle')}
        description={t('highlights.upload.stopBody')}
        confirmLabel={t('highlights.upload.stop')}
        cancelLabel={t('highlights.upload.keep')}
        onConfirm={panel.confirmStop}
      />
    </div>
  );
}
