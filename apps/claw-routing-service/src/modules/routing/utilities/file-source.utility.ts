import {
  FileAction,
  FileFormat,
  FileInputFamily,
  type FileIntent,
  type FileSourceHandle,
} from '@claw/shared-types';
import { FILE_URL_IN_TEXT } from '../constants/file-fallback.constants';
import { FILE_JOINING_OPS } from '../constants/file-intent-answer.constants';
import { FILE_AFTER_HOST } from '../constants/file-manifest.constants';
import type { FileManifest, FileManifestItem } from '../types/file-understanding.types';
import { bareAddress } from './file-manifest.utility';

/** What the previous answer was when it left a file behind; the publisher lists that file as FILE1. */
const MADE_A_FILE: ReadonlySet<string> = new Set(['FILE', 'IMAGE', 'VIDEO', 'AUDIO']);

export function attachedNow(manifest: FileManifest): FileManifestItem[] {
  return manifest.items.filter((item) => item.handle.startsWith('ATT'));
}

function hostOf(address: string): string {
  return (bareAddress(address).split(FILE_AFTER_HOST).at(0) ?? '').toLowerCase();
}

/** The message holds an address the manifest does not list: only a model can judge that one. */
export function typesUnlistedLink(message: string, manifest: FileManifest): boolean {
  const listed = new Set(
    manifest.items
      .filter((item) => item.handle.startsWith('LINK'))
      .map((item) => hostOf(item.name)),
  );
  return (message.match(FILE_URL_IN_TEXT) ?? []).some((address) => !listed.has(hostOf(address)));
}

/**
 * The file a request means when it names none: what is attached now, else the file the last answer
 * made, else the only file or link of the chat.
 */
export function likelySource(
  manifest: FileManifest,
  previousTurnKind?: string,
): FileManifestItem | 'NONE' | 'SEVERAL' {
  const attached = attachedNow(manifest);
  const candidates = attached.length > 0 ? attached : manifest.items;
  if (candidates.length < 2) return candidates[0] ?? 'NONE';
  const made = attached.length === 0 && MADE_A_FILE.has(previousTurnKind ?? '');
  const newest = made ? candidates.find((item) => item.handle === 'FILE1') : undefined;
  return newest ?? 'SEVERAL';
}

/** Work that uses every file of the message: a zip, a merge, or pictures laid out as one PDF. */
function bringsTogether(
  { action, ops, outputFormats }: Pick<FileIntent, 'action' | 'ops' | 'outputFormats'>,
  attached: readonly FileManifestItem[],
): boolean {
  const intoPdf = outputFormats.length === 1 && outputFormats[0] === FileFormat.PDF;
  return (
    action === FileAction.ARCHIVE ||
    ops.some((op) => FILE_JOINING_OPS.has(op.type)) ||
    (intoPdf && attached.every((item) => item.family === FileInputFamily.IMAGE))
  );
}

/** The sources of a request that names none, or null when several could be meant. */
export function sourcesFor(
  intent: Pick<FileIntent, 'action' | 'ops' | 'outputFormats'>,
  manifest: FileManifest,
  previousTurnKind?: string,
): FileSourceHandle[] | null {
  const source = likelySource(manifest, previousTurnKind);
  if (source === 'NONE') {
    const isAnswer = intent.action === FileAction.CONVERT && previousTurnKind === 'TEXT';
    return isAnswer ? ['THREAD'] : null;
  }
  if (source !== 'SEVERAL') return [source.handle];
  const attached = attachedNow(manifest);
  return attached.length > 1 && bringsTogether(intent, attached)
    ? attached.map((item) => item.handle)
    : null;
}
