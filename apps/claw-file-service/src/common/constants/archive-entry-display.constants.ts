/**
 * An archive entry's name is chosen by whoever built the archive and can be hundreds of thousands
 * of characters (a tar carries any length). Messages and log lines name it, so a hostile one made
 * a 200 KB log line and a 200 KB `extractionError` that chat then hands to the model (2026-11-29).
 * Names up to this long are shown whole.
 */
export const ARCHIVE_ENTRY_NAME_DISPLAY_MAX_CHARS = 200;
