/** What a browser sends for a file whose extension its OS has no type for. */
export const UNLABELLED_UPLOAD_MIME_TYPE = 'application/octet-stream';

/**
 * Extensions a browser often leaves unlabelled (Windows without the HEIF codec
 * reports `.heic` with an empty type; no OS knows `.hevc`). Mirrors the MIME
 * types file-service accepts: it converts HEIC / HEIF / AVIF / TIFF / BMP to
 * JPEG on upload, and ffmpeg reads the video containers. A document or a text
 * format left as octet-stream is stored, but its text never reaches the model.
 */
export const UPLOAD_MIME_BY_EXTENSION: ReadonlyMap<string, string> = new Map([
  ['heic', 'image/heic'],
  ['heics', 'image/heic-sequence'],
  ['heif', 'image/heif'],
  ['heifs', 'image/heif-sequence'],
  ['avif', 'image/avif'],
  ['tif', 'image/tiff'],
  ['tiff', 'image/tiff'],
  ['bmp', 'image/bmp'],
  ['mkv', 'video/x-matroska'],
  ['3gp', 'video/3gpp'],
  ['3g2', 'video/3gpp2'],
  ['m4v', 'video/x-m4v'],
  ['hevc', 'video/hevc'],
  ['h265', 'video/h265'],
  ['265', 'video/h265'],
  ['opus', 'audio/opus'],
  ['odt', 'application/vnd.oasis.opendocument.text'],
  ['ods', 'application/vnd.oasis.opendocument.spreadsheet'],
  ['odp', 'application/vnd.oasis.opendocument.presentation'],
  ['epub', 'application/epub+zip'],
  ['parquet', 'application/vnd.apache.parquet'],
  ['ics', 'text/calendar'],
  ['vcf', 'text/vcard'],
  ['vtt', 'text/vtt'],
  ['srt', 'application/x-subrip'],
  ['ipynb', 'application/x-ipynb+json'],
  ['tsv', 'text/tab-separated-values'],
  ['stl', 'model/stl'],
]);

/** Other names some systems give a type file-service knows under one name; it refuses the others. */
export const UPLOAD_MIME_ALIASES: ReadonlyMap<string, string> = new Map([
  ['text/x-vcard', 'text/vcard'],
  ['text/directory', 'text/vcard'],
  ['application/vcard', 'text/vcard'],
  ['text/srt', 'application/x-subrip'],
  ['text/x-srt', 'application/x-subrip'],
  ['application/srt', 'application/x-subrip'],
  ['application/x-srt', 'application/x-subrip'],
  ['application/ics', 'text/calendar'],
  ['application/parquet', 'application/vnd.apache.parquet'],
  ['application/x-parquet', 'application/vnd.apache.parquet'],
  // Windows registers .stl as a certificate list.
  ['application/vnd.ms-pki.stl', 'model/stl'],
  ['application/sla', 'model/stl'],
  ['video/matroska', 'video/x-matroska'],
]);
