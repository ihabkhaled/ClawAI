import type { IpIntelFiles } from './ip-intel.types';

function filePath(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

/** The one place this module reads `process.env`. Both files are optional. */
export function loadIpIntelFiles(): IpIntelFiles {
  return {
    databaseFile: filePath(process.env['WATCHDOG_IP_DATABASE_FILE']),
    torExitFile: filePath(process.env['WATCHDOG_TOR_EXIT_FILE']),
  };
}
