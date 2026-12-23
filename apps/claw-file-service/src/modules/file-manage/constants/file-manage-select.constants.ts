/** The columns a search or delete reads: never the bytes or the text. */
export const FILE_MANAGE_ROW_SELECT = {
  id: true,
  filename: true,
  mimeType: true,
  sizeBytes: true,
  createdAt: true,
} as const;
