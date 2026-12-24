import { type DeliverFileResponse, LinkFileFormat, LinkFileResultCode } from '@claw/shared-types';

import {
  ANTIVIRUS_UNAVAILABLE_ERROR_CODE,
  FILE_SECURITY_CHECK_FAILED_ERROR_CODE,
} from '../../../common/constants/clamav.constants';
import { BusinessException } from '../../../common/errors';
import { isArchiveMimeType } from '../../../common/utilities/archive-format.utility';
import { LinkFileStep } from '../../../common/enums/link-file-step.enum';
import { LinkSourceKind } from '../../../common/enums/link-source-kind.enum';
import {
  LINK_DEFAULT_NAME,
  LINK_DOCUMENT_MIME_TYPES,
  LINK_EXTENSION_BY_MIME,
  LINK_FORMAT_MIME,
  LINK_HTML_COMMENT,
  LINK_HTML_START,
  LINK_IMAGE_TARGETS,
  LINK_NAME_MAX_CHARS,
  LINK_RENDER_TARGETS,
  LINK_SNIFF_BYTES,
  LINK_TEXT_MIME_BY_EXTENSION,
  LINK_TEXT_MIME_TYPES,
  LINK_TEXT_TARGETS,
  LINK_UNTYPED_MIME_TYPES,
  PAGE_READER_BUSY_CODE,
  PAGE_TOO_COMPLEX_CODE,
} from '../constants/link-file.constants';
import {
  IMAGE_TOO_LARGE_CODE,
  NORMALIZED_IMAGE_CODE,
} from '../constants/image-normalization.constants';
import type { LinkSource } from '../types/link-file.types';

/**
 * The real type of downloaded bytes. The signature in the bytes wins; a page is a page whatever the
 * server called it; only a textual format, which has no signature, is taken from the header. A
 * binary type the bytes do not show is kept so the magic-byte check refuses it.
 */
export function sourceMimeType(
  buffer: Buffer,
  detected: string | null,
  declared: string,
  name = '',
): string {
  const svg = declared === 'image/svg+xml' && detected === 'application/xml';
  if (detected !== null && !svg) {
    return detected;
  }
  const head = buffer.subarray(0, LINK_SNIFF_BYTES).toString('utf8');
  if (LINK_HTML_START.test(head.replaceAll(LINK_HTML_COMMENT, ''))) {
    return 'text/html';
  }
  const trusted = LINK_UNTYPED_MIME_TYPES.has(declared) && isText(buffer);
  const named = trusted ? LINK_TEXT_MIME_BY_EXTENSION.get(extensionOf(name)) : undefined;
  return named ?? (declared === '' ? 'application/octet-stream' : declared);
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot).toLowerCase();
}

/** True for bytes that are readable UTF-8 text. */
function isText(buffer: Buffer): boolean {
  if (buffer.includes(0)) {
    return false;
  }
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return true;
  } catch {
    return false;
  }
}

export function sourceKind(mimeType: string): LinkSourceKind {
  if (mimeType.startsWith('image/')) {
    return LinkSourceKind.IMAGE;
  }
  if (mimeType === 'application/pdf') {
    return LinkSourceKind.PDF;
  }
  if (mimeType === 'text/html') {
    return LinkSourceKind.HTML;
  }
  if (LINK_DOCUMENT_MIME_TYPES.has(mimeType)) {
    return LinkSourceKind.DOCUMENT;
  }
  return LINK_TEXT_MIME_TYPES.has(mimeType) ? LinkSourceKind.TEXT : LinkSourceKind.OTHER;
}

export function planLinkFile(
  mimeType: string,
  format: LinkFileFormat,
  resize = false,
): LinkFileStep {
  if (resize) {
    const redraw = format === LinkFileFormat.ORIGINAL || LINK_IMAGE_TARGETS.has(format);
    return mimeType.startsWith('image/') && redraw ? LinkFileStep.IMAGE : LinkFileStep.NONE;
  }
  if (format === LinkFileFormat.ORIGINAL || LINK_FORMAT_MIME.get(format) === mimeType) {
    return LinkFileStep.KEEP;
  }
  if (format === LinkFileFormat.ZIP) {
    return LinkFileStep.ZIP;
  }
  const kind = sourceKind(mimeType);
  if (kind === LinkSourceKind.IMAGE) {
    return LINK_IMAGE_TARGETS.has(format) ? LinkFileStep.IMAGE : LinkFileStep.NONE;
  }
  if (kind !== LinkSourceKind.OTHER && LINK_TEXT_TARGETS.has(format)) {
    return LinkFileStep.TEXT;
  }
  const csvToSheet = mimeType === 'text/csv' && format === LinkFileFormat.XLSX;
  return csvToSheet || (LINK_RENDER_TARGETS.get(kind)?.includes(format) ?? false)
    ? LinkFileStep.RENDER
    : LinkFileStep.NONE;
}

/**
 * The stored name. A type with no extension of its own keeps the server's, so the security check's
 * extension blocklist still sees a `tool.exe`.
 */
export function linkFileName(dispositionName: string, url: string, mimeType: string): string {
  const base = linkBaseName(dispositionName, url);
  const raw = dispositionName === '' && URL.canParse(url) ? new URL(url).pathname : dispositionName;
  return LINK_EXTENSION_BY_MIME.has(mimeType)
    ? nameWithMime(base, mimeType)
    : `${base}${/\.[a-z0-9]{1,8}$/iu.exec(raw)?.[0] ?? ''}`;
}

/** A safe base name from the server's name or the URL's last segment, without an extension. */
export function linkBaseName(dispositionName: string, url: string): string {
  const fromUrl = URL.canParse(url) ? (new URL(url).pathname.split('/').at(-1) ?? '') : '';
  let name = dispositionName === '' ? fromUrl : dispositionName;
  try {
    name = decodeURIComponent(name);
  } catch {
    // A name that does not decode is used as written.
  }
  const bare = name
    .replaceAll(/[^\p{L}\p{M}\p{N} _.-]/gu, ' ')
    .replace(/\.[\p{L}\p{N}]{1,8}$/u, '')
    .replaceAll(/\.+/gu, ' ')
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .slice(0, LINK_NAME_MAX_CHARS)
    .trim();
  return bare === '' ? LINK_DEFAULT_NAME : bare;
}

export function nameWithMime(filename: string, mimeType: string): string {
  const extension = LINK_EXTENSION_BY_MIME.get(mimeType) ?? '';
  return extension === '' || filename.toLowerCase().endsWith(extension)
    ? filename
    : `${filename.replace(/\.[\p{L}\p{N}]{1,8}$/u, '')}${extension}`;
}

/** The raster type written: the asked one, else the source's own when it can be written. */
export function imageTarget(
  format: LinkFileFormat,
  sourceMime: string,
): { format: 'png' | 'jpg' | 'webp'; mimeType: string } {
  const keeps = format === LinkFileFormat.ORIGINAL;
  if (format === LinkFileFormat.JPG || (keeps && sourceMime === 'image/jpeg')) {
    return { format: 'jpg', mimeType: 'image/jpeg' };
  }
  if (format === LinkFileFormat.WEBP || (keeps && sourceMime === 'image/webp')) {
    return { format: 'webp', mimeType: 'image/webp' };
  }
  return { format: 'png', mimeType: 'image/png' };
}

export function delivered(
  source: LinkSource,
  fileId: string,
  filename: string,
  mimeType: string,
  buffer: Buffer,
  sizeBytes = buffer.length,
): DeliverFileResponse {
  return {
    code: LinkFileResultCode.DELIVERED,
    sourceName: source.filename,
    sourceMimeType: source.mimeType,
    output: { fileId, filename, mimeType, sizeBytes },
  };
}

export function failureCode(error: unknown): LinkFileResultCode {
  if (!(error instanceof BusinessException)) {
    return LinkFileResultCode.FAILED;
  }
  if (error.code === ANTIVIRUS_UNAVAILABLE_ERROR_CODE) {
    return LinkFileResultCode.SCANNER_UNAVAILABLE;
  }
  if (error.code === FILE_SECURITY_CHECK_FAILED_ERROR_CODE) {
    return LinkFileResultCode.REFUSED;
  }
  if (error.code === PAGE_READER_BUSY_CODE) {
    return LinkFileResultCode.BUSY;
  }
  if (error.code === PAGE_TOO_COMPLEX_CODE) {
    return LinkFileResultCode.PAGE_TOO_COMPLEX;
  }
  if (error.code === IMAGE_TOO_LARGE_CODE) {
    return LinkFileResultCode.TOO_LARGE;
  }
  return error.code === NORMALIZED_IMAGE_CODE
    ? LinkFileResultCode.UNREADABLE
    : LinkFileResultCode.FAILED;
}

/** Handing these back must not start a job: transcription costs credit, and archives hold audio. */
export function isStoredOnlyOnHandBack(mimeType: string): boolean {
  return (
    mimeType.startsWith('audio/') || mimeType.startsWith('video/') || isArchiveMimeType(mimeType)
  );
}
