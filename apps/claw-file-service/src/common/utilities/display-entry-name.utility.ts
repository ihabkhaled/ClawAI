import { ARCHIVE_ENTRY_NAME_DISPLAY_MAX_CHARS } from '../constants/archive-entry-display.constants';

/**
 * An archive entry's name as it appears in a log line or an error message: whole when it is short,
 * otherwise its start and how long it is. The entry itself is judged on its full name; only the
 * words about it are cut.
 */
export function displayEntryName(name: string): string {
  return name.length <= ARCHIVE_ENTRY_NAME_DISPLAY_MAX_CHARS
    ? name
    : `${name.slice(0, ARCHIVE_ENTRY_NAME_DISPLAY_MAX_CHARS)}... (${String(name.length)} characters)`;
}
