/**
 * Most characters of a file's text the owner's chunk viewer receives. A 50 MB text file is one 50 MB
 * chunk; the download button gives the whole file. Models read the internal route, which is not cut.
 */
export const CHUNK_PREVIEW_MAX_CHARS = 200_000;
