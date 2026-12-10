import { logger } from '../../shared/logger';

/** `ENOENT` means the file is not there (yet): expected on a host without that log, not a fault. */
export function isMissingFileError(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === 'ENOENT';
}

/** `EACCES` / `EPERM`: the file exists but this process may not read it. */
export function isPermissionError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === 'EACCES' || code === 'EPERM';
}

/**
 * Builds the `onError` for one tailed file. A missing file is one warn per path (the tail
 * re-reports on every watch attempt); any other error stays at error level.
 */
export function createTailErrorHandler(
  filePath: string,
  warnedPaths: Set<string>,
): (error: unknown) => void {
  return (error) => {
    const message = error instanceof Error ? error.message : String(error);
    if (isMissingFileError(error)) {
      if (warnedPaths.has(filePath)) return;
      warnedPaths.add(filePath);
      logger.warn({ filePath }, '[watchdog:log] log file not found; reading it once it exists');
      return;
    }
    logger.error({ filePath, error: message }, '[watchdog:log] failed to tail file');
  };
}
