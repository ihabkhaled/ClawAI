/** The container family the first bytes of Live's media claim. */
export type LiveMediaContainer =
  'ISO_BMFF' | 'EBML' | 'MPEG_TS' | 'FLV' | 'OGG' | 'FLAC' | 'WAV' | 'ID3' | 'MPEG_AUDIO' | 'AC3';

/** What is declared to file-service about the bytes (never a user's name). */
export type FileScanDeclaration = {
  readonly filename: string;
  readonly mimeType: string;
};

export type LiveImageKind = {
  readonly mimeType: string;
  readonly extension: string;
};
