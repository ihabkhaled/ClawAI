export type FileScanTarget = {
  filename: string;
  mimeType: string;
};

export type FileScanInput = FileScanTarget & {
  content: Buffer;
};
