import { Download } from 'lucide-react';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { WATCHDOG_EXPORT_LABEL_KEYS } from '@/constants/watchdog-explorer.constants';
import type { WatchdogExportControlsProps } from '@/types/watchdog-explorer.types';

/** One button per file format, and the notice when the service cut the file short. */
export function WatchdogExportControls({
  exporter,
  formats,
  t,
}: WatchdogExportControlsProps): ReactElement {
  return (
    <div className="flex flex-col items-start gap-1">
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label={t('adminWatchdog.pages.export.group')}
      >
        {formats.map((format) => (
          <Button
            key={format}
            type="button"
            variant="outline"
            size="sm"
            disabled={exporter.isExporting}
            onClick={() => exporter.download(format)}
            className="touch:min-h-11"
          >
            <Download className="me-1 h-4 w-4" aria-hidden="true" />
            {t(WATCHDOG_EXPORT_LABEL_KEYS[format])}
          </Button>
        ))}
      </div>
      <p aria-live="polite" className="text-muted-foreground text-xs">
        {exporter.isExporting ? t('adminWatchdog.pages.export.exporting') : null}
        {exporter.isTruncated ? t('adminWatchdog.pages.export.truncated') : null}
      </p>
    </div>
  );
}
