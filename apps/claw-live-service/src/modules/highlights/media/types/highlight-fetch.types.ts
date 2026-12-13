import type { IncomingMessage } from 'node:http';

import type { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightSourceLinkPort } from '../../contracts/ports/highlight-source-link.port';
import type { HighlightFetchDownloadManager } from '../managers/highlight-fetch-download.manager';

/** What one vendor-link download is asked to do. */
export type HighlightFetchRequest = {
  /** The signed address the paid service gave. Never logged. */
  url: string;
  /** The extension the service named; must be a container the pipeline keeps. */
  extension: string;
  /** A job work directory from MediaWorkspacePort. */
  targetDirectory: string;
  maxBytes: bigint;
  timeoutMs: number;
  generation: number;
};

/** One response to a request through the guard; `release` closes its connection. */
export type HighlightFetchResponse = {
  status: number;
  location: string | null;
  contentLength: bigint | null;
  body: IncomingMessage;
  release: () => void;
};

/** The source file ACQUIRE works on, and what is known of how it got there. */
export type HighlightAcquiredSource = {
  path: string;
  /** The hash the scanner cleared; absent for a source that was not scanned here (an upload, a recorded source). */
  scannedSha256?: string;
  /** True for a file fetched through the paid service: it is held to the length the job was priced from. */
  isFetched?: boolean;
};

/** What ACQUIRE needs to answer a refusal of a YouTube link through the paid service. */
export type HighlightVendorTools = {
  fetcher: HighlightFetchDownloadManager;
  links: HighlightSourceLinkPort;
  /** The refusal of our own attempt: what the stage fails with when the paid service gives nothing. */
  original: HighlightError;
};
