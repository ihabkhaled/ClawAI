'use client';

import Link from 'next/link';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { UploadProgressIndicator } from '@/components/files/upload-progress-indicator';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants/routes.constants';
import { HighlightUploadPhase } from '@/enums/highlight.enum';
import { useHighlightUploadWidget } from '@/hooks/highlights/use-highlight-upload-widget';
import { useTranslation } from '@/lib/i18n';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/**
 * The upload in progress, floating under the top bar (never over the bottom navigation or a composer)
 * on every portal page. Pressing it opens the new-highlight page, which shows the same upload.
 */
export function HighlightUploadWidget(): React.ReactElement | null {
  const { t } = useTranslation();
  const widget = useHighlightUploadWidget(t);
  const { state } = widget;
  if (!widget.isVisible) {
    return null;
  }
  return (
    <section
      aria-label={t('highlights.upload.widgetLabel')}
      data-testid="highlight-upload-widget"
      className="bg-card border-border fixed end-3 top-[4.5rem] z-40 flex w-[min(20rem,calc(100vw-1.5rem))] flex-col gap-2 rounded-xl border p-3 shadow-lg"
    >
      <Link
        href={ROUTES.HIGHLIGHT_NEW}
        title={t('highlights.upload.open')}
        className="focus-visible:ring-primary/40 flex min-w-0 flex-col gap-1 rounded-md focus-visible:ring-2 focus-visible:outline-none"
      >
        <bdi
          dir={resolveTextDirection(state.fileName ?? '')}
          className="truncate text-sm font-medium"
        >
          {state.fileName}
        </bdi>
        <span role="status" className="text-muted-foreground text-xs">
          {widget.statusText}
        </span>
      </Link>
      {state.progress !== null && state.phase === HighlightUploadPhase.UPLOADING ? (
        <UploadProgressIndicator progress={state.progress} />
      ) : null}
      {widget.keptText === null ? null : (
        <p className="text-muted-foreground text-xs">{widget.keptText}</p>
      )}
      {widget.message === null ? null : (
        <p role="alert" className="text-destructive text-xs">
          {widget.message}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {widget.canContinue ? (
          <Button type="button" size="sm" onClick={widget.askContinue}>
            {t('highlights.upload.continue')}
          </Button>
        ) : null}
        {widget.canPause ? (
          <Button type="button" size="sm" variant="outline" onClick={widget.pause}>
            {t('highlights.upload.pause')}
          </Button>
        ) : null}
        {widget.canResume ? (
          <Button type="button" size="sm" onClick={widget.resume}>
            {t('highlights.upload.resume')}
          </Button>
        ) : null}
        {widget.canStartAgain ? (
          <Button type="button" size="sm" onClick={widget.startAgain}>
            {t('highlights.upload.startAgain')}
          </Button>
        ) : null}
        {widget.canStop ? (
          <Button type="button" size="sm" variant="outline" onClick={widget.askStop}>
            {t('highlights.upload.stop')}
          </Button>
        ) : null}
        {widget.canDispose ? (
          <Button type="button" size="sm" variant="outline" onClick={widget.dispose}>
            {t('highlights.upload.dispose')}
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={widget.isConfirming}
        onOpenChange={widget.setConfirming}
        title={widget.confirmTitle}
        description={widget.confirmBody}
        confirmLabel={widget.confirmLabel}
        cancelLabel={t('highlights.upload.keep')}
        onConfirm={widget.confirm}
      />
    </section>
  );
}
