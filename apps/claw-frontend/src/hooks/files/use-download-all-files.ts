import { useEffect, useRef, useState } from 'react';

import { DOWNLOAD_ALL_GAP_MS } from '@/constants/file-studio.constants';
import { useTranslation } from '@/lib/i18n';
import { filesRepository } from '@/repositories/files/files.repository';
import type { DeliveredFile, UseDownloadAllFilesReturn } from '@/types/file-studio.types';
import { saveBlobDownload } from '@/utilities/file-download.utility';

/**
 * Saves several finished files one after another: never two in memory at once, and a file that fails does not stop
 * the rest. `stop` ends after the file in hand; leaving the page stops it too.
 */
export function useDownloadAllFiles(files: readonly DeliveredFile[]): UseDownloadAllFilesReturn {
  const { t } = useTranslation();
  const [isRunning, setIsRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [failedNames, setFailedNames] = useState<string[]>([]);
  const stopped = useRef(false);

  useEffect(() => {
    stopped.current = false;
    return () => {
      stopped.current = true;
    };
  }, []);

  const run = async (): Promise<void> => {
    for (const [index, file] of files.entries()) {
      if (stopped.current) {
        break;
      }
      let name = file.filename;
      try {
        name ??= (await filesRepository.getFile(file.fileId)).filename;
        saveBlobDownload(await filesRepository.downloadBlob(file.fileId), name);
        await new Promise((resolve) => setTimeout(resolve, DOWNLOAD_ALL_GAP_MS));
      } catch {
        setFailedNames((names) => [...names, name ?? t('chat.attachedFile')]);
      }
      setDone(index + 1);
    }
    setIsRunning(false);
  };

  const start = (): void => {
    if (isRunning) {
      return;
    }
    stopped.current = false;
    setDone(0);
    setFailedNames([]);
    setIsRunning(true);
    void run();
  };

  const stop = (): void => {
    stopped.current = true;
  };

  return { isRunning, done, failedNames, start, stop };
}
