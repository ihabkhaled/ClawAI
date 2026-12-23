import type { JobHeader, JobReplyHeader } from '../protocol/protocol.types';

export type JobCall = {
  baseUrl: string;
  header: JobHeader;
  inputPaths: readonly string[];
  /** An empty directory of the caller; outputs are written as `<index>.<format>`. */
  outputDir: string;
  /** Aborting it cancels the job in the worker and rejects the call. */
  signal?: AbortSignal;
};

export type JobReply = { header: JobReplyHeader; files: string[] };
