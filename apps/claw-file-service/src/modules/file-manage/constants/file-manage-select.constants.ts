/** The columns a search or delete reads: never the bytes or the text. */
export const FILE_MANAGE_ROW_SELECT = [
  'id',
  'filename',
  'mimeType',
  'sizeBytes',
  'createdAt',
] as const;
