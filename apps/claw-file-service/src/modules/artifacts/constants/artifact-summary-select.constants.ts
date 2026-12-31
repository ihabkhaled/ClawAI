/** Every column the owner sees. `content` is deliberately absent: a list never ships the bodies. */
export const ARTIFACT_SUMMARY_SELECT = [
  'id',
  'publicId',
  'title',
  'filename',
  'mimeType',
  'sizeBytes',
  'sha256',
  'createdAt',
] as const;
