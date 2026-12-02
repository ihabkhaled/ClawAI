// The highlight volumes. HighlightAsset.relativePath and ClipStorePort paths are relative to
// HIGHLIGHT_DATA_ROOT and start with one of the two directories below. Paths are built only from
// validated ids and fixed file names; symlinks are never followed.

export const HIGHLIGHT_DATA_ROOT = '/var/lib/claw-highlights';
/** Source, audio and frames; wiped after the job. Worker only. */
export const HIGHLIGHT_WORK_DIRECTORY = 'work';
/** Finished clips, thumbnails and captions; kept for the retention days. */
export const HIGHLIGHT_CLIPS_DIRECTORY = 'clips';
/**
 * Video files users uploaded and nobody took yet (ADR-254). The API container writes it; the worker
 * mounts the same volume read-only and copies the file into the job's work folder.
 */
export const HIGHLIGHT_UPLOAD_DIRECTORY = 'uploads';
/** The file being received, then (renamed once every chunk arrived) the file the job reads. */
export const HIGHLIGHT_UPLOAD_PART_FILE = 'upload.part';
export const HIGHLIGHT_UPLOAD_SOURCE_FILE = 'source.bin';
/** Ids that may become a path segment. */
export const HIGHLIGHT_PATH_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u;
/**
 * Partial files are named `<name>.part-<generation>` (generation = the lease generation of the unit
 * that writes them; every media request carries it) and renamed atomically when complete. The tool
 * writes the partial name and renames it to the final name only on success; a leftover partial of
 * an older generation is removed by the work-volume sweeper.
 */
export const HIGHLIGHT_PARTIAL_FILE_MARKER = '.part-';
