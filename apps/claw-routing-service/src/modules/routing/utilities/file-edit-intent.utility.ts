import {
  FileAction,
  FileDestination,
  FileFormat,
  FileInputFamily,
  type FileIntent,
  FileOpType,
  type FileSourceHandle,
  findFileCapability,
  resolveFileFormat,
} from '@claw/shared-types';
import { FILE_FALLBACK_CONFIDENCE } from '../constants/file-fallback.constants';
import { FILE_READABLE_FAMILIES } from '../constants/file-request.constants';
import { FILE_FAMILY_BY_FORMAT } from '../constants/file-terms.constants';
import { FILE_UNKNOWN_LANGUAGE } from '../constants/file-text.constants';
import type {
  FileEditEmail,
  FileEditLock,
  FileEditPart,
  FileEditRequest,
} from '../types/file-edit-words.types';
import type { FileManifest, FileManifestItem } from '../types/file-understanding.types';
import { libraryOf } from './file-edit-request.utility';
import { attachedNow, likelySource } from './file-source.utility';

function intentOf(part: FileEditPart): FileIntent {
  return {
    outputFormats: [],
    ops: [],
    ambiguity: null,
    refusal: null,
    language: FILE_UNKNOWN_LANGUAGE,
    confidence: FILE_FALLBACK_CONFIDENCE,
    ...part,
  };
}

/** The format in a file's own name. */
export function ownFormat(item: FileManifestItem): FileFormat | null {
  return resolveFileFormat(item.name.slice(item.name.lastIndexOf('.') + 1));
}

/**
 * The one file such a request can be about: just sent, or just made. After an answer about something
 * else "pages 2 to 5" may be about that answer.
 */
function fileAtHand(manifest: FileManifest, previousTurnKind?: string): FileManifestItem | null {
  const isMade = previousTurnKind !== undefined && previousTurnKind !== 'TEXT';
  if (attachedNow(manifest).length === 0 && !isMade) return null;
  const item = likelySource(manifest, previousTurnKind);
  return typeof item === 'string' || item.handle.startsWith('LINK') ? null : item;
}

/** The file with one change, kept in its own type; a photo that type cannot be written in, as JPG. */
function changed(item: FileManifestItem, ops: FileIntent['ops']): FileIntent | null {
  const source = ownFormat(item);
  const { family } = item;
  if (family === null || source === null) return null;
  const outputs = family === FileInputFamily.IMAGE ? [source, FileFormat.JPG] : [source];
  const output = outputs.find(
    (candidate) =>
      findFileCapability({
        input: family,
        action: FileAction.EDIT,
        output: candidate,
        source,
        ops: ops.map((op) => op.type),
      }) !== null,
  );
  return output === undefined
    ? null
    : intentOf({ action: FileAction.EDIT, sources: [item.handle], outputFormats: [output], ops });
}

/**
 * A type that takes no password is offered as one that does, by the step that carries it out. Only a
 * document, or the word "password", says so much: "lock it" about a photo may be about a phone.
 */
function locked(item: FileManifestItem, { ops, named }: FileEditLock): FileIntent | null {
  const format = ownFormat(item);
  const isDocument = item.family !== null && FILE_READABLE_FAMILIES.has(item.family);
  return format !== null && (named || isDocument)
    ? intentOf({
        action: FileAction.EDIT,
        sources: [item.handle],
        outputFormats: [format],
        ops,
      })
    : changed(item, ops);
}

/** Several files of one type become one of that type; a scan and photos become one PDF. */
function merged(format: FileFormat | null, manifest: FileManifest): FileIntent | null {
  const attached = attachedNow(manifest);
  if (attached.length < 2) return null;
  const [own, ...others] = new Set(attached.map(ownFormat));
  const isPaper = attached.every(
    ({ family }) => family === FileInputFamily.PDF || family === FileInputFamily.IMAGE,
  );
  const hasPdf = attached.some(({ family }) => family === FileInputFamily.PDF);
  const pdf = isPaper && (hasPdf || format === FileFormat.PDF) ? FileFormat.PDF : null;
  const output = pdf ?? (others.length === 0 ? (own ?? null) : null);
  if (output === null || (format !== null && format !== output)) return null;
  const input = FILE_FAMILY_BY_FORMAT.get(output);
  const joins =
    input !== undefined &&
    findFileCapability({
      input,
      action: FileAction.EDIT,
      output,
      source: output,
      ops: [FileOpType.MERGE],
    }) !== null;
  const sources = attached.map((item): FileSourceHandle => item.handle);
  return joins
    ? intentOf({
        action: FileAction.EDIT,
        sources,
        outputFormats: [output],
        ops: [{ type: FileOpType.MERGE }],
      })
    : null;
}

/** The file at hand, else one the user stored: "my pdf". Never sent before the user's own click. */
function emailed(
  request: FileEditEmail,
  manifest: FileManifest,
  previousTurnKind?: string,
): FileIntent | null {
  const { format, media, mine } = request;
  const isMeant = (item: FileManifestItem): boolean =>
    !item.handle.startsWith('LINK') &&
    (format === null || ownFormat(item) === format) &&
    (media === null || String(item.family) === media);
  const send = { action: FileAction.SEND_FILE, destination: FileDestination.EMAIL } as const;
  const item = fileAtHand(manifest, previousTurnKind);
  if (item !== null && isMeant(item)) return intentOf({ ...send, sources: [item.handle] });
  const library = libraryOf(request);
  if (!mine || library === undefined) return null;
  const [known, ...others] = manifest.items.filter(isMeant);
  return known !== undefined && others.length === 0
    ? intentOf({ ...send, sources: [known.handle] })
    : intentOf({ ...send, sources: [], library });
}

/** A change of the file at hand, or null when no file is, or its type has no such change. */
export function fromFileEdit(
  request: FileEditRequest,
  manifest: FileManifest,
  previousTurnKind?: string,
): FileIntent | null {
  if (request.kind === 'MERGE') return merged(request.format, manifest);
  if (request.kind === 'EMAIL') return emailed(request, manifest, previousTurnKind);
  const item = fileAtHand(manifest, previousTurnKind);
  if (item === null) return null;
  if (request.kind === 'SOUND') {
    return item.family === FileInputFamily.VIDEO
      ? intentOf({
          action: FileAction.CONVERT,
          sources: [item.handle],
          outputFormats: [FileFormat.MP3],
        })
      : null;
  }
  if (request.kind === 'OPS') return changed(item, request.ops);
  return request.kind === 'LOCK' ? locked(item, request) : null;
}

/** Finding shows what there is; deleting only opens the question the user has to answer. */
export function fromStoredFile(
  request: FileEditRequest,
  manifest: FileManifest,
): FileIntent | null {
  if ((request.kind !== 'FIND' && request.kind !== 'DELETE') || attachedNow(manifest).length > 0) {
    return null;
  }
  const action = request.kind === 'FIND' ? FileAction.SEARCH_FILES : FileAction.DELETE_FILES;
  return intentOf({ action, sources: [], library: { name: request.name } });
}
