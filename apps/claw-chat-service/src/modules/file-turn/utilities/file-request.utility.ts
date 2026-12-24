import {
  type DeliverFileResponse,
  type DeliverResize,
  FILE_FORMAT_SAME,
  FileAction,
  FileFormat,
  FileInputFamily,
  FileMissing,
  type FileOp,
  FileOpType,
  LinkFileFormat,
  LinkFileResultCode,
  resolveFileFormat,
} from '@claw/shared-types';

import type { FileRenderBody } from '../../chat-messages/types/file-render.types';
import type { FileContentCandidate } from '../../chat-messages/types/file-writer.types';
import {
  LINK_TEXT_FORMATS,
  READABLE_FAMILIES,
  REWRITTEN_FORMATS,
} from '../constants/file-lane.constants';
import {
  FILE_TURN_MODEL,
  FILE_TURN_PROVIDER,
  RENDER_PROMPT_MAX_CHARS,
  WRITER_EDITABLE_FORMATS,
} from '../constants/file-turn.constants';
import { NAMES_A_CHANGE_PATTERN } from '../constants/wording-change.constants';
import { FileGenerationKind } from '../enums/file-generation-kind.enum';
import type { EditPlan, FileRoute } from '../types/file-route.types';
import type { FileTransformRequest } from '../types/file-transform.types';
import type { FilePlan, FileRef, FileTurn } from '../types/file-turn.types';
import type { FileFinish } from '../types/file-work.types';
import { familyOfRef, formatOfFile } from './file-format.utility';
import { manyFilesName, renderedName } from './file-output-name.utility';
import { isRewritten } from './file-lane.utility';
import { pendingOf } from './file-turn-state.utility';
import { lastAnswerRequest, pastedDataFormat } from './pasted-text.utility';

/** The last answer already asked what to change. */
export function askedForAValue(turn: FileTurn): boolean {
  return pendingOf(turn.messages)?.intent.ambiguity?.missing === FileMissing.VALUE;
}

/** The action the user is after, so a short answer can finish it. Left as ASK when nothing says. */
export function actionOf(turn: FileTurn, missing: FileMissing): FileAction {
  const { action, ops, outputFormats } = turn.intent;
  if (action !== FileAction.ASK) {
    return action;
  }
  if (ops.length > 0) {
    return FileAction.EDIT;
  }
  if (missing === FileMissing.FORMAT) {
    return turn.sources.length > 0 ? FileAction.CONVERT : FileAction.CREATE;
  }
  return missing === FileMissing.SOURCE && outputFormats.length > 0
    ? FileAction.CONVERT
    : FileAction.ASK;
}

/** The first type asked for, as a type of ours; the file's own when none or the same is asked. */
export function targetOf({ intent }: FileTurn, ref: FileRef): FileFormat | null {
  const [name = FILE_FORMAT_SAME] = intent.outputFormats;
  return name === FILE_FORMAT_SAME ? ref.format : resolveFileFormat(name);
}

/**
 * Readings that leave the words open: an edit of a file only a writer can change, with nothing
 * named, something "created" in another language, which is a translation or a new text, and a
 * message that names a change the reading says nothing of.
 */
export function mayAlsoReword(turn: FileTurn): boolean {
  const { intent, sources } = turn;
  const { action, ops, changesWords } = intent;
  const [ref, ...more] = sources;
  if (changesWords === true || ref === undefined || ref.text !== undefined) {
    return false;
  }
  const target = targetOf(turn, ref);
  const readable = READABLE_FAMILIES.has(familyOfRef(ref));
  const isEdit =
    action === FileAction.EDIT &&
    ops.length === 0 &&
    more.length === 0 &&
    target !== null &&
    target === ref.format &&
    isRewritten(ref, target) &&
    !WRITER_EDITABLE_FORMATS.has(target) &&
    !REWRITTEN_FORMATS.has(target);
  const isCreate =
    action === FileAction.CREATE && ops.some((op) => op.type === FileOpType.TRANSLATE);
  return readable && (isCreate || isEdit || isUnread(turn, sources));
}

/** The message names a change of the words, by the reading's own doubt or by a word of change. */
export function namesAChange({ intent, request }: FileTurn): boolean {
  return intent.mayChangeWords === true || NAMES_A_CHANGE_PATTERN.test(request);
}

/** The words name a change, and the reading of them has only the type or the operations. */
function isUnread(turn: FileTurn, sources: readonly FileRef[]): boolean {
  const { action, ops } = turn.intent;
  // A pack of files is a part too; taking an archive apart is not.
  const isPack = action === FileAction.ARCHIVE && !opensArchive(turn, sources);
  const isPart =
    isPack || action === FileAction.CONVERT || (action === FileAction.EDIT && ops.length > 0);
  return isPart && namesAChange(turn);
}

/** Long pasted words stay in the message they came in. */
export function storable(ref: FileRef): FileRef {
  const { text: _text, ...rest } = ref;
  return rest;
}

/** The same thing asked of the ADR-315 step, when that step can do all of it. */
export function linkRequest(
  turn: FileTurn,
  ref: FileRef,
): { format: LinkFileFormat; resize?: DeliverResize } | null {
  const { ops, outputFormats, action } = turn.intent;
  // A change in words or an archive to open needs the bytes: the link step would hand back the original.
  const others =
    action === FileAction.CREATE ||
    action === FileAction.ARCHIVE ||
    (action === FileAction.EDIT && ops[0]?.type !== FileOpType.RESIZE);
  if (others || outputFormats.length > 1) {
    return null;
  }
  const [name = 'same'] = outputFormats;
  const asked = name === 'same' ? null : resolveFileFormat(name);
  const picture = [LinkFileFormat.PNG, LinkFileFormat.JPG, LinkFileFormat.WEBP].find(
    (format) => String(format) === String(asked),
  );
  const same = name === 'same' || (asked !== null && asked === ref.format);
  const format = same
    ? LinkFileFormat.ORIGINAL
    : (picture ?? (asked === null ? undefined : LINK_TEXT_FORMATS.get(asked)));
  if (format === undefined) {
    return null;
  }
  const [op, ...more] = ops;
  if (op === undefined) {
    // "smaller" of a page or file nobody can guess at still goes to the step that sees the bytes.
    return { format };
  }
  if (more.length > 0 || op.type !== FileOpType.RESIZE) {
    return null;
  }
  const { width, height } = op;
  return width === undefined && height === undefined
    ? { format, resize: { smaller: true } }
    : {
        format,
        resize: {
          ...(width === undefined ? {} : { width }),
          ...(height === undefined ? {} : { height }),
        },
      };
}

/** A fetched link as a file, or as the words of its page. Null when neither came back. */
export function fetchedRef(ref: FileRef, result: DeliverFileResponse): FileRef | null {
  const { handle, origin } = ref;
  if (result.code === LinkFileResultCode.DELIVERED && result.output !== undefined) {
    const { fileId, filename, mimeType, sizeBytes } = result.output;
    const format = formatOfFile(filename, mimeType);
    return { handle, origin, fileId, name: filename, mimeType, sizeBytes, format };
  }
  if (result.code === LinkFileResultCode.RENDER_NEEDED && result.render !== undefined) {
    const { markdown: text } = result.render;
    return { handle, origin, name: ref.name, url: ref.url, text, format: null };
  }
  return null;
}

/** Only the passwords these operations name, by reference. */
export function usedSecrets(
  turn: FileTurn,
  ops: readonly FileOp[],
): Record<string, string> | undefined {
  const refs = ops.flatMap((op) => (op.type === FileOpType.PASSWORD ? [op.passwordRef] : []));
  const used = refs.flatMap((ref) => {
    const value = turn.secrets.get(ref);
    return value === undefined ? [] : [[ref, value] as const];
  });
  return used.length === 0 ? undefined : Object.fromEntries(used);
}

/** What is done to the file once a writer's words are in it, with the passwords it needs. */
export function finishFor(turn: FileTurn, { finish }: FileRoute): FileFinish | undefined {
  if (finish === null) {
    return undefined;
  }
  const secrets = usedSecrets(turn, finish.ops);
  return { ops: finish.ops, ...(secrets === undefined ? {} : { secrets }) };
}

/** One job of the converter on stored files and words, with the edits planned for it. */
export function workerRequest(
  turn: FileTurn,
  refs: readonly FileRef[],
  job: Pick<FileTransformRequest, 'action' | 'engine' | 'outputFormats'> & { ops: FileOp[] },
  { reservation, plan }: Pick<FileTransformRequest, 'reservation'> & { plan?: EditPlan | null },
): FileTransformRequest {
  const [first] = refs;
  const isText = plan?.kind === 'TEXT';
  const ops = plan?.kind === 'OPS' ? [...plan.ops, ...job.ops] : job.ops;
  const words: readonly FileRef[] = isText ? [] : refs;
  const texts: NonNullable<FileTransformRequest['texts']> = words.flatMap((ref) =>
    ref.text === undefined ? [] : [{ format: textFormat(ref), content: ref.text }],
  );
  if (plan?.kind === 'OFFICE') {
    texts.push({ format: FileFormat.JSON, content: plan.content });
  }
  if (isText && first !== undefined) {
    const name = first.fileId === undefined ? {} : { name: first.name };
    texts.push({ format: textFormat(first), content: plan.content, ...name });
  }
  const secrets = usedSecrets(turn, ops);
  const outputName =
    plan?.kind === 'OFFICE' && first !== undefined
      ? first.name
      : manyFilesName(job.action, ops, refs, turn.locale);
  return {
    userId: turn.userId,
    reservation,
    // Text that was changed here is written out again; there is nothing left to edit in it.
    action: isText ? FileAction.CONVERT : job.action,
    ...(job.engine === undefined ? {} : { engine: job.engine }),
    sources: words.flatMap((ref) => (ref.fileId === undefined ? [] : [{ fileId: ref.fileId }])),
    ...(texts.length === 0 ? {} : { texts }),
    outputFormats: job.outputFormats,
    ops,
    // The plan goes with the file, and a file of two things would be called "edited"; a joined file or a pack
    // has no one file to take its name from.
    ...(outputName === undefined ? {} : { outputName }),
    locale: turn.locale,
    ...(secrets === undefined ? {} : { secrets }),
  };
}

function textFormat(ref: FileRef): FileFormat {
  return (ref.text === undefined ? ref.format : pastedDataFormat(ref.text)) ?? FileFormat.TXT;
}

/** The render job of words that exist, or of a stored file the renderer reads itself. */
export function renderBodyOf(
  turn: FileTurn,
  plan: Pick<FilePlan, 'ops' | 'sources'>,
  format: FileFormat,
  kind: FileGenerationKind,
  /** The model that translates. Without one no model takes part, and the reply says so. */
  writer: FileContentCandidate = { provider: FILE_TURN_PROVIDER, model: FILE_TURN_MODEL },
): FileRenderBody {
  const [first] = plan.sources;
  const { fileId, text } = first ?? {};
  const translate = plan.ops.find((op) => op.type === FileOpType.TRANSLATE);
  const name = renderedName(
    ownNameOf(first),
    translate?.type === FileOpType.TRANSLATE ? translate.targetLanguage : undefined,
  );
  // A file with no heading is named after its prompt, and "pdf please" is no name for an answer.
  const asked = first?.handle === 'THREAD' ? lastAnswerRequest(turn.messages, turn.latest) : '';
  return {
    prompt: (asked === '' ? turn.request : asked).slice(0, RENDER_PROMPT_MAX_CHARS),
    content: text ?? '',
    format: format.toUpperCase(),
    provider: writer.provider,
    model: writer.model,
    userId: turn.userId,
    kind,
    ...(fileId === undefined || text !== undefined ? {} : { sourceFileId: fileId }),
    ...(text !== undefined && kind === FileGenerationKind.NICHE
      ? { contentFormat: FileFormat.MD }
      : {}),
    ...(translate?.type === FileOpType.TRANSLATE
      ? { targetLanguage: translate.targetLanguage }
      : {}),
    ...(name === '' ? {} : { filename: name }),
  };
}

/** The file's name without its ending. Words of the chat have none. */
/** The name of the user's file without its type; words he typed have none. */
export function ownNameOf(ref: FileRef | undefined): string {
  return ref === undefined || ref.handle === 'PASTE' || ref.handle === 'THREAD'
    ? ''
    : ref.name.replace(/\.[^.]+$/u, '');
}

/** Opening an archive is the archive step's work, and that one reads attached files only. */
export function opensArchive({ intent }: FileTurn, sources: readonly FileRef[]): boolean {
  const { action, ops, outputFormats } = intent;
  return (
    action === FileAction.ARCHIVE &&
    ops.length === 0 &&
    sources.every((ref) => familyOfRef(ref) === FileInputFamily.ARCHIVE) &&
    outputFormats.every(
      (name) =>
        name === FILE_FORMAT_SAME ||
        sources.some(({ format }) => format === resolveFileFormat(name)),
    )
  );
}
