import { FileAction, FileFormat, type FileOp, FileOpType } from '@claw/shared-types';

import { fenceWebSource } from '../../chat-messages/utilities/untrusted-fence.utility';
import { MARKDOWN_NICHE_FORMATS, WRITTEN_AS_JSON_FORMATS } from '../constants/file-lane.constants';
import { SHOWN_NAME_MAX_CHARS } from '../constants/file-route.constants';
import {
  WRITE_ALSO_CHANGE,
  WRITE_BEFORE_FINISH,
  WRITE_EDITED_SOURCE,
  WRITE_EDITED_SOURCES,
  WRITE_FROM_LAST_ANSWER,
  WRITE_FROM_PASTE,
  WRITE_FROM_SOURCES,
  WRITE_IN_LANGUAGE,
  WRITE_TRANSLATED_SOURCE,
  WRITE_WITH_OPERATIONS,
} from '../constants/writer-instruction.constants';
import { FileGenerationKind } from '../enums/file-generation-kind.enum';
import type { FilePlan, FileRef, FileTurn } from '../types/file-turn.types';
import type { FileFinish, FileWork } from '../types/file-work.types';
import { ownNameOf } from './file-request.utility';

/** The writer's order for one file: what to make, from what, and what to say under it. */
export function fileWorkFor(
  turn: FileTurn,
  /** The sources as the writer gets them, and the operations it follows itself. */
  plan: Pick<FilePlan, 'ops' | 'sources'>,
  target: {
    format: FileFormat;
    kind: FileGenerationKind;
    notes: string[];
    operationIndex: number;
    finish?: FileFinish;
  },
): FileWork {
  const { format, kind, notes, operationIndex, finish } = target;
  const [first] = plan.sources;
  const instruction = instructionFor(turn, plan, finish?.ops ?? []);
  const table =
    kind === FileGenerationKind.VISUAL && first !== undefined && first.format === FileFormat.CSV;
  const project = kind === FileGenerationKind.PROJECT && first?.format === FileFormat.ZIP;
  const sourceFileId = table || project ? first.fileId : undefined;
  return {
    ...(WRITTEN_AS_JSON_FORMATS.has(format)
      ? { format: 'JSON', convertTo: format }
      : { format: format.toUpperCase() }),
    kind,
    ...(kind === FileGenerationKind.NICHE
      ? { contentFormat: MARKDOWN_NICHE_FORMATS.has(format) ? 'md' : 'json' }
      : {}),
    ...(sourceFileId === undefined ? {} : { sourceFileId }),
    ...(instruction === '' ? {} : { instruction }),
    request: turn.request,
    locale: turn.locale,
    notes,
    operationIndex,
    ...(copiesSource(turn, plan)
      ? { wholeSources: storedIds(plan.sources), ...newVersionName(plan) }
      : {}),
    ...(finish === undefined ? {} : { finish }),
  };
}

/** True when the file is a new version of a stored source, so a cut source would lose content. */
export function copiesSource(
  { intent }: FileTurn,
  { ops, sources }: Pick<FilePlan, 'ops' | 'sources'>,
): boolean {
  const translated =
    intent.changesWords !== true && ops.some((op) => op.type === FileOpType.TRANSLATE);
  return (
    (translated || intent.action !== FileAction.CREATE) &&
    sources.some((ref) => ref.fileId !== undefined && ref.format !== FileFormat.ZIP)
  );
}

/** "add eggs to the list" gives the list back, not a file called after the request. */
function newVersionName({ sources: [ref, ...more] }: Pick<FilePlan, 'sources'>): {
  filename?: string;
} {
  const name = more.length > 0 ? '' : ownNameOf(ref);
  return name === '' ? {} : { filename: name };
}

function storedIds(sources: readonly FileRef[]): string[] {
  return sources.flatMap((ref) => (ref.fileId === undefined ? [] : [ref.fileId]));
}

function instructionFor(
  turn: FileTurn,
  plan: Pick<FilePlan, 'ops' | 'sources'>,
  finish: readonly FileOp[],
): string {
  // A translation is the main order when there is something to translate.
  const others = plan.ops.filter(
    (op) => op.type !== FileOpType.TRANSLATE || plan.sources.length === 0,
  );
  const parts = [
    sourceInstruction(turn, plan),
    others.length === 0 ? '' : withValue(WRITE_WITH_OPERATIONS, 'OPERATIONS', shownOps(others)),
    finish.length === 0 ? '' : withValue(WRITE_BEFORE_FINISH, 'OPERATIONS', shownOps(finish)),
  ];
  return parts.filter((part) => part !== '').join('\n');
}

function sourceInstruction(turn: FileTurn, plan: Pick<FilePlan, 'ops' | 'sources'>): string {
  const { sources } = plan;
  const [first] = sources;
  if (first === undefined) {
    return '';
  }
  const editing = turn.intent.action !== FileAction.CREATE && isChanged(turn);
  const translate = plan.ops.find((op) => op.type === FileOpType.TRANSLATE);
  const order =
    translate?.type === FileOpType.TRANSLATE
      ? translationOrder(turn, translate.targetLanguage)
      : '';
  if (first.handle === 'THREAD') {
    return [order, order === '' && editing ? '' : WRITE_FROM_LAST_ANSWER].join(' ').trim();
  }
  if (first.handle === 'PASTE') {
    return order === '' && !editing ? WRITE_FROM_PASTE : order;
  }
  const names = sources.map(shownName).join(', ');
  const edited =
    sources.length > 1 ? withValue(WRITE_EDITED_SOURCES, 'NAMES', names) : WRITE_EDITED_SOURCE;
  const own = editing ? edited : withValue(WRITE_FROM_SOURCES, 'NAMES', names);
  const isNew = turn.intent.action === FileAction.CREATE && turn.intent.changesWords === true;
  const main = order === '' ? own : [order, ...(isNew ? [own] : [])].join(' ');
  // Words fetched from the web or cut out of a file are a stranger's, so they are fenced.
  const pages = sources.flatMap((ref, index) =>
    ref.text === undefined
      ? []
      : [
          fenceWebSource({
            n: index + 1,
            url: ref.url ?? '',
            title: ref.name.slice(0, SHOWN_NAME_MAX_CHARS),
            text: ref.text,
          }),
        ],
  );
  return [main, ...pages].join('\n');
}

/** The words themselves are to change, with or without anything else. */
function isChanged({ intent }: FileTurn): boolean {
  return intent.action === FileAction.EDIT || intent.changesWords === true;
}

/** The whole text in another language, and what the request asks for besides that. */
function translationOrder({ intent }: FileTurn, language: string): string {
  if (intent.changesWords !== true) {
    return withValue(WRITE_TRANSLATED_SOURCE, 'LANGUAGE', language);
  }
  return intent.action === FileAction.CREATE
    ? withValue(WRITE_IN_LANGUAGE, 'LANGUAGE', language)
    : [withValue(WRITE_TRANSLATED_SOURCE, 'LANGUAGE', language), WRITE_ALSO_CHANGE].join(' ');
}

/** A replacer function: `$&` in a file name is a name, not a pattern. */
function withValue(template: string, key: string, value: string): string {
  return template.replace(`{${key}}`, () => value);
}

/** A name on one line, quoted and escaped: it is whatever a stranger called the file. */
function shownName(ref: FileRef): string {
  return JSON.stringify(ref.name.slice(0, SHOWN_NAME_MAX_CHARS));
}

/** A password is named only by its server handle; the value never reaches a model. */
export function shownOps(ops: readonly FileOp[]): string {
  return JSON.stringify(
    ops.map((op) => (op.type === FileOpType.PASSWORD ? { type: op.type, mode: op.mode } : op)),
  );
}
