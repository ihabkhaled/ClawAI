/** What another service needs to work on a generated picture, clip or sound. */
export type StoredFileRef = {
  /** Its id in file-service; null until the media was made and handed over. */
  fileId: string | null;
};
