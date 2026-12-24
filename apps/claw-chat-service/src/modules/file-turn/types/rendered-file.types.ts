/** The part of a file-generation record this service reads. */
export type GenerationRecord = {
  userId: string;
  status: string;
  filename?: string | null;
  errorCode?: string | null;
  errorParams?: Record<string, string | number> | null;
  assets?: { storageKey: string; mimeType?: string; sizeBytes?: number | null }[];
};
