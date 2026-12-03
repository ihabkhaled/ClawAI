/**
 * Which containers ffprobe may open for a file. A download can be any of the five a source can be; an uploaded video
 * can only be MP4/MOV or Matroska/WebM, so its probe never loads the MPEG-TS, FLV or WAV parsers (attack review of
 * ADR-259, item 5). The scope is an enum so no text of a caller ever reaches an ffprobe argument.
 */
export enum HighlightProbeScope {
  DOWNLOAD = 'DOWNLOAD',
  UPLOAD = 'UPLOAD',
}
