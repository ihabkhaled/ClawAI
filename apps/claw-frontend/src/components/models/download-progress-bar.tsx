import { Loader2, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { PULL_JOB_STATUS_LABEL_KEYS } from '@/constants/code-label.constants';
import { useTranslation } from '@/lib/i18n';
import type { DownloadProgressBarProps } from '@/types';
import { formatBytes, formatDuration, formatSpeed } from '@/utilities';
import { codeLabel } from '@/utilities/code-label.utility';

export function DownloadProgressBar({
  job,
  stats,
  onCancel,
  isCancelPending,
  t,
}: DownloadProgressBarProps) {
  const { locale } = useTranslation();
  const progressValue = job.progress ?? 0;
  const canCancel =
    job.status === 'PENDING' || job.status === 'IN_PROGRESS' || job.status === 'INSTALLING';
  const isInstalling =
    job.status === 'INSTALLING' || job.phase === 'INSTALLING' || job.phase === 'FINALIZING';
  const retryAttempts = job.retryAttempts ?? 0;

  return (
    <div className="flex items-center gap-3 rounded-md border p-3">
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center justify-between text-sm">
          <span className="truncate font-medium">{job.modelName}</span>
          <div className="text-muted-foreground flex shrink-0 items-center gap-2">
            {!isInstalling && stats && stats.speedBytesPerSec > 0 ? (
              <span className="text-xs">{formatSpeed(stats.speedBytesPerSec, locale)}</span>
            ) : null}
            {isInstalling ? (
              <Loader2 className="text-primary size-3 animate-spin" aria-hidden />
            ) : null}
            <span>{codeLabel(PULL_JOB_STATUS_LABEL_KEYS, job.status, t)}</span>
          </div>
        </div>
        <Progress value={isInstalling ? 100 : progressValue} className="h-2" />
        {isInstalling ? (
          <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 text-xs">
            <span className="text-primary">{t('catalog.installing')}</span>
            {job.installStep ? <span className="font-mono">{job.installStep}</span> : null}
            {stats ? (
              <span>
                {t('catalog.elapsed', { duration: formatDuration(stats.elapsedMs, locale) })}
              </span>
            ) : null}
          </div>
        ) : (
          <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 text-xs">
            <span>{Math.round(progressValue)}%</span>
            {job.downloadedBytes !== null && job.totalBytes !== null ? (
              <span>
                {formatBytes(job.downloadedBytes)} / {formatBytes(job.totalBytes)}
              </span>
            ) : null}
            {stats ? (
              <span>
                {t('catalog.elapsed', { duration: formatDuration(stats.elapsedMs, locale) })}
              </span>
            ) : null}
            {stats && stats.estimatedRemainingMs !== null ? (
              <span>
                {t('catalog.timeLeft', {
                  duration: formatDuration(stats.estimatedRemainingMs, locale),
                })}
              </span>
            ) : null}
            {retryAttempts > 0 ? (
              <span className="text-amber-500">
                {t('catalog.retrying')}: {retryAttempts}
              </span>
            ) : null}
          </div>
        )}
      </div>
      {canCancel ? (
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0"
          onClick={() => onCancel(job.id)}
          disabled={isCancelPending}
          aria-label={t('catalog.cancel')}
        >
          <X className="h-4 w-4" />
        </Button>
      ) : null}
    </div>
  );
}
