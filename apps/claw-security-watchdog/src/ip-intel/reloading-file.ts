import { readFile, stat } from 'node:fs/promises';

import { logger } from '../shared/logger';

interface Loaded<T> {
  version: string;
  value: Promise<T | null>;
}

/**
 * A file parsed once and parsed again when its modification time or size changes. A missing,
 * unreadable, oversized or unparseable file answers `null`; it never throws. A failed read is tried
 * again on the next call. The path is operator
 * configuration, never request input.
 */
export function createReloadingFile<T>(
  parse: (text: string) => T | null | Promise<T | null>,
  maxBytes: number,
): (path: string | null) => Promise<T | null> {
  let loaded: Loaded<T> | null = null;

  const load = async (path: string): Promise<T | null> => {
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- operator-configured path
      const value = await parse(await readFile(path, 'utf8'));
      if (value === null) logger.warn({ path }, 'watchdog ip-intel: file has no usable content');
      return value;
    } catch (error) {
      logger.warn({ path, error: String(error) }, 'watchdog ip-intel: file could not be read');
      // A failed read is not remembered: the file may be fine on the next try, unchanged.
      loaded = null;
      return null;
    }
  };

  return async (path) => {
    if (path === null) return null;
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- operator-configured path
      const info = await stat(path);
      if (!info.isFile() || info.size > maxBytes) {
        logger.warn({ path, bytes: info.size }, 'watchdog ip-intel: not a file, or over the cap');
        return null;
      }
      const version = `${path}|${info.mtimeMs}|${info.size}`;
      // The promise is cached, so concurrent requests share one read.
      if (loaded?.version !== version) loaded = { version, value: load(path) };
      return await loaded.value;
    } catch (error) {
      logger.warn({ path, error: String(error) }, 'watchdog ip-intel: file is not available');
      return null;
    }
  };
}
