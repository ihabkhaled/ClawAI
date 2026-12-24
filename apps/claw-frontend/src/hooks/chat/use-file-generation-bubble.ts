import { useCallback, useEffect, useState } from 'react';

import { FILE_EXPIRY_TICK_MS } from '@/constants/file-generation.constants';
import { useFileDownload } from '@/hooks/chat/use-file-download';
import { useFileGenerationListener } from '@/hooks/chat/use-file-generation-listener';
import { fileGenerationRepository } from '@/repositories/file-generation/file-generation.repository';
import type { FileErrorParams, UseFileCardResult } from '@/types/file-card.types';
import {
  fileAssetMinutesLeft,
  isFileAssetExpired,
  latestFileAsset,
} from '@/utilities/file-asset.utility';
import { refusalParams } from '@/utilities/file-reason.utility';

/**
 * Everything a generated file in the chat needs: its latest asset, whether
 * its hour is up, a live minutes-left count, download on click, and retry or
 * free rebuild that watch the job again so the new file appears in place.
 */
export function useFileGenerationBubble(generationId: string): UseFileCardResult {
  const [refreshKey, setRefreshKey] = useState(0);
  const [isRebuilding, setIsRebuilding] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [actionErrorCode, setActionErrorCode] = useState<string | null>(null);
  const [actionErrorParams, setActionErrorParams] = useState<FileErrorParams | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const { generation, problem } = useFileGenerationListener(generationId, refreshKey);
  const downloader = useFileDownload();

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), FILE_EXPIRY_TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const asset = latestFileAsset(generation?.assets);
  const expired =
    asset !== undefined &&
    (isFileAssetExpired(asset, now) || downloader.expiredPath === asset.downloadUrl);
  const minutesLeft = asset === undefined || expired ? null : fileAssetMinutesLeft(asset, now);

  const download = useCallback((): void => {
    if (asset !== undefined && generation !== null) {
      void downloader.download(asset.downloadUrl, generation.filename ?? 'download');
    }
  }, [asset, generation, downloader]);

  const checkAgain = useCallback((): void => setRefreshKey((key) => key + 1), []);

  const run = useCallback(
    (action: () => Promise<void>, setBusy: (busy: boolean) => void): void => {
      setBusy(true);
      setActionErrorCode(null);
      void action()
        .then(checkAgain)
        .catch((error: unknown) => {
          const code: unknown =
            typeof error === 'object' && error !== null ? Reflect.get(error, 'code') : undefined;
          setActionErrorCode(typeof code === 'string' ? code : '');
          setActionErrorParams(refusalParams(error));
        })
        .finally(() => setBusy(false));
    },
    [checkAgain],
  );

  const rebuild = useCallback(
    (): void => run(() => fileGenerationRepository.rebuild(generationId), setIsRebuilding),
    [generationId, run],
  );
  const retry = useCallback(
    (): void => run(() => fileGenerationRepository.retry(generationId), setIsRetrying),
    [generationId, run],
  );

  return {
    generation,
    problem,
    asset,
    expired,
    minutesLeft,
    isRebuilding,
    isRetrying,
    actionErrorCode,
    actionErrorParams,
    isDownloading: downloader.isDownloading,
    downloadFailed: downloader.failed,
    download,
    rebuild,
    retry,
    checkAgain,
  };
}
