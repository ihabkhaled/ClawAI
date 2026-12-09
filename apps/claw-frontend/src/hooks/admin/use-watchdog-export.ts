import { useCallback, useState } from 'react';

import type { WatchdogExportFormat } from '@/enums/watchdog-export-format.enum';
import { useTranslation } from '@/lib/i18n';
import { downloadWatchdogExport } from '@/repositories/admin/security-watchdog.repository';
import type {
  WatchdogExportController,
  WatchdogExportRequest,
} from '@/types/watchdog-explorer.types';
import { showToast } from '@/utilities';
import { saveBlobDownload } from '@/utilities/file-download.utility';

/** Downloads one dataset with the filters on screen and remembers whether the file was cut short. */
export function useWatchdogExport({
  dataset,
  getFilters,
}: WatchdogExportRequest): WatchdogExportController {
  const { t } = useTranslation();
  const [isExporting, setIsExporting] = useState(false);
  const [isTruncated, setIsTruncated] = useState(false);

  const download = useCallback(
    (format: WatchdogExportFormat): void => {
      setIsExporting(true);
      setIsTruncated(false);
      void downloadWatchdogExport(dataset, format, getFilters())
        .then((file) => {
          saveBlobDownload(file.blob, file.filename);
          setIsTruncated(file.truncated);
        })
        .catch(() => showToast.error({ title: t('adminWatchdog.pages.export.failed') }))
        .finally(() => setIsExporting(false));
    },
    [dataset, getFilters, t],
  );

  return { isExporting, isTruncated, download };
}
