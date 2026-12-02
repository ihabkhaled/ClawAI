'use client';

import { useRef, useState } from 'react';

import { UploadProgressIndicator } from '@/components/files/upload-progress-indicator';
import { Button } from '@/components/ui/button';
import { HIGHLIGHT_UPLOAD_ACCEPT } from '@/constants/highlight-upload.constants';
import { HighlightUploadPhase } from '@/enums/highlight.enum';
import type { HighlightUploadPanelProps } from '@/types/highlight-upload.types';
import { formatHighlightUploadBytes } from '@/utilities/highlight-upload.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/**
 * Step 1, "Upload a file" (ADR-254): a picker and a drop zone, the plan's longest video and the
 * largest file before and after choosing, progress, cancel and retry. A refusal is shown by its code
 * as a sentence about a file. The chosen file's name is shown here only and is never sent.
 */
export function HighlightUploadPanel({
  upload,
  t,
  maxSeconds,
  maxBytes,
}: HighlightUploadPanelProps): React.ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const [isOver, setIsOver] = useState(false);
  const { phase } = upload;
  const isBusy =
    phase === HighlightUploadPhase.STARTING ||
    phase === HighlightUploadPhase.UPLOADING ||
    phase === HighlightUploadPhase.CHECKING;
  const limits = [
    maxSeconds === null
      ? null
      : t('highlights.upload.limitLength', { minutes: Math.floor(maxSeconds / 60) }),
    maxBytes === null
      ? null
      : t('highlights.upload.limitSize', { size: formatHighlightUploadBytes(maxBytes) }),
  ].filter((line): line is string => line !== null);

  function pick(files: FileList | null): void {
    const chosen = files?.[0];
    if (chosen !== undefined) {
      upload.choose(chosen);
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid="highlight-upload-panel">
      <input
        ref={input}
        id="highlight-upload-input"
        type="file"
        accept={HIGHLIGHT_UPLOAD_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="highlight-upload-input"
        onChange={(event) => {
          pick(event.target.files);
          // The same file may be chosen again after a failure.
          event.target.value = '';
        }}
      />
      {isBusy || phase === HighlightUploadPhase.READY ? null : (
        <div
          className={`border-border flex flex-col items-center gap-3 rounded-lg border-2 border-dashed p-6 text-center transition-colors ${isOver ? 'bg-accent' : 'bg-card'}`}
          data-testid="highlight-upload-drop"
          onDragOver={(event) => {
            event.preventDefault();
            setIsOver(true);
          }}
          onDragLeave={() => setIsOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setIsOver(false);
            pick(event.dataTransfer.files);
          }}
        >
          <p className="text-sm font-medium">{t('highlights.upload.dropTitle')}</p>
          <Button type="button" onClick={() => input.current?.click()}>
            {t('highlights.upload.choose')}
          </Button>
          <p className="text-muted-foreground text-xs">{t('highlights.upload.formats')}</p>
        </div>
      )}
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
      {phase === HighlightUploadPhase.STARTING ? (
        <p role="status" className="text-muted-foreground text-sm">
          {t('highlights.upload.starting')}
        </p>
      ) : null}
      {phase === HighlightUploadPhase.UPLOADING && upload.progress !== null ? (
        <UploadProgressIndicator progress={upload.progress} />
      ) : null}
      {phase === HighlightUploadPhase.CHECKING ? (
        <p role="status" className="text-muted-foreground text-sm">
          {t('highlights.upload.checking')}
        </p>
      ) : null}
      {upload.error === null ? null : (
        <p role="alert" className="text-destructive text-sm" data-testid="highlight-upload-error">
          {upload.error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {isBusy ? (
          <Button type="button" variant="outline" onClick={upload.cancel}>
            {t('highlights.upload.cancel')}
          </Button>
        ) : null}
        {phase === HighlightUploadPhase.FAILED && upload.canRetry ? (
          <Button type="button" onClick={upload.retry}>
            {t('highlights.upload.retry')}
          </Button>
        ) : null}
        {phase === HighlightUploadPhase.READY || phase === HighlightUploadPhase.FAILED ? (
          <Button type="button" variant="outline" onClick={upload.reset}>
            {t('highlights.upload.another')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
