import type { HighlightUploadView } from '@claw/shared-types';

/**
 * Provided by upload under HIGHLIGHT_UPLOAD_PORT (ADR-254). Jobs ask whether an uploaded file can
 * still be used; retention removes files with a job or an account so none is left behind. Every
 * call is idempotent.
 */
export type HighlightUploadPort = {
  /**
   * True while the user's own upload is checked (READY) and either no job has taken it or only an
   * unsuccessful one whose keep window is still open (ADR-270).
   */
  isUsable(userId: string, uploadId: string): Promise<boolean>;
  /** The kept file of the user's unsuccessful job, ready for a new job; null when there is none. */
  keptViewForJob(userId: string, jobId: string): Promise<HighlightUploadView | null>;
  /** The upload a job reads, or null for a job from a link. Read before the job's rows go. */
  uploadOfJob(jobId: string): Promise<string | null>;
  /** Deletes the upload's file and row. An upload that is gone is done. */
  remove(uploadId: string): Promise<void>;
  /** Deletes every upload of the account: files and rows. Throws when something is left. */
  purgeUser(userId: string): Promise<void>;
};
