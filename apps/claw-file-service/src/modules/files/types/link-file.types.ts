import type { AddressResolver } from '@claw/shared-utilities';
import type { FileProvenance, LinkFileResultCode } from '@claw/shared-types';

export type LinkDownloadOptions = {
  maxBytes: number;
  timeoutMs: number;
  /** Tests inject a table; production uses the operating system. */
  resolve?: AddressResolver;
};

export type LinkDownload =
  | { ok: true; buffer: Buffer; contentType: string; finalUrl: string; dispositionName: string }
  | { ok: false; code: LinkFileResultCode; httpStatus?: number };

export type LinkSource = {
  filename: string;
  mimeType: string;
  buffer: Buffer;
  /** Set when the source is already a stored file of the user's. */
  fileId?: string;
  /** Kept by every file made from the source. Absent: an ordinary upload. */
  provenance?: FileProvenance;
};

export type LinkSourceOutcome =
  { ok: true; source: LinkSource } | { ok: false; code: LinkFileResultCode; httpStatus?: number };

export type ReadablePage = { title: string; markdown: string };
