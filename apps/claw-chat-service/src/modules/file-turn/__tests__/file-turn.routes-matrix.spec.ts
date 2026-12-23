import {
  FILE_FORMAT_FAMILY,
  FileAction,
  FileFormat,
  type FileInputFamily,
  type FileOp,
  FileOpType,
  FileOwnerService,
  FilePasswordMode,
  findFileCapability,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { WRITER_KINDS, WRITTEN_AS_JSON_FORMATS } from '../constants/file-lane.constants';
import { SHEET_FORMATS, TABLE_EDIT_FORMATS } from '../constants/file-route.constants';
import { FileLane } from '../enums/file-lane.enum';
import type { FilePart, FileRoute, RouteAnswer, RoutesAsk } from '../types/file-route.types';
import type { FileRef } from '../types/file-turn.types';
import { familyOfRef } from '../utilities/file-format.utility';
import { joinsPages, routesFor } from '../utilities/file-route.utility';
import { pastedDataFormat } from '../utilities/pasted-text.utility';
import { FORMATS, opSets, sourceSets } from './support/file-matrix';

/**
 * Every action x every source x every type x every operation (alone and next to the ones people add
 * to anything) x one file and several: whatever is asked is in the way the file is made, or named.
 */
// One request in seventeen keeps the run short, spread evenly because the lists are no multiple of
// it. All 3 million: FILE_MATRIX_EVERY=1 (about four minutes).
const EVERY = Number(process.env['FILE_MATRIX_EVERY'] ?? 17);
const ACTIONS = [FileAction.CREATE, FileAction.CONVERT, FileAction.EDIT, FileAction.ARCHIVE];

const typesOf = (ops: readonly FileOp[] = []): FileOpType[] => ops.map((op) => op.type);

/** A file laid out anew has none of the old one's hidden data. The only operation met by itself. */
const isMetFreshly = (op: FileOp, part: FilePart): boolean =>
  op.type === FileOpType.METADATA &&
  !op.keep &&
  [FileLane.WRITE, FileLane.RENDER, FileLane.DELIVER].includes(part.choice.lane);

function lostIn(route: FileRoute, ops: readonly FileOp[]): string[] {
  const last = typesOf(route.finish?.ops);
  return ops.flatMap((op) => {
    const kept = route.parts.every(
      (part) =>
        last.includes(op.type) ||
        typesOf(part.before?.ops).includes(op.type) ||
        typesOf(part.ops).includes(op.type) ||
        (op.type === FileOpType.MERGE && part.joins === true) ||
        isMetFreshly(op, part),
    );
    return kept ? [] : [`operation ${op.type}`];
  });
}

const isWorker = (
  input: FileInputFamily,
  source: FileFormat,
  job: { action: FileAction; ops: FileOp[]; output: FileFormat },
): boolean =>
  findFileCapability({ ...job, input, source, ops: typesOf(job.ops) })?.owner ===
  FileOwnerService.CONVERT_WORKER;

/** The jobs of a way that no engine would take. */
function impossibleIn({ format, parts, finish }: FileRoute): string[] {
  const bad: string[] = [];
  for (const { before, choice, ops, output, sources } of parts) {
    for (const { format: from, ...ref } of sources) {
      if (before !== null && from !== null) {
        const job = { ...before, output: before.output ?? from };
        const pairs = typesOf(before.ops).some((type) => type === FileOpType.COMPARE);
        if (!pairs && !isWorker(familyOfRef({ ...ref, format: from }), from, job)) {
          bad.push(`before ${from}: ${typesOf(before.ops).join()}`);
        }
      }
    }
    const direct = before === null && choice.lane === FileLane.TRANSFORM;
    // A pair or a clip with its subtitles has one input that names the row.
    const known = sources.some((ref) => {
      const from =
        ref.text === undefined ? ref.format : (pastedDataFormat(ref.text) ?? FileFormat.TXT);
      return (
        direct &&
        from !== null &&
        isWorker(FILE_FORMAT_FAMILY[from], from, { action: choice.action, ops, output })
      );
    });
    const packs = direct && choice.action === FileAction.ARCHIVE;
    if (direct && !known && !packs) {
      bad.push(`job ${output}: ${typesOf(ops).join()}`);
    }
    const translates = ops.every((op) => op.type === FileOpType.TRANSLATE);
    if ([FileLane.RENDER, FileLane.DELIVER, FileLane.SAME].includes(choice.lane) && !translates) {
      bad.push(`${choice.lane} cannot do ${typesOf(ops).join()}`);
    }
  }
  if (finish !== null) {
    const from = parts[0]?.output ?? format;
    if (!isWorker(FILE_FORMAT_FAMILY[from], from, finish)) {
      bad.push(`finish ${from}: ${typesOf(finish.ops).join()}`);
    }
  }
  return bad;
}

const isLock = (op: FileOp): boolean =>
  op.type === FileOpType.PASSWORD && op.mode === FilePasswordMode.ADD;

/** What went wrong with one request, in words; nothing for one that is carried out or said. */
function faultsOf(ask: RoutesAsk, { routes, left, blocked }: RouteAnswer): string[] {
  const used = new Set(routes.flatMap((route) => route.parts.flatMap((part) => part.sources)));
  const lost: FileRef[] = ask.sources.filter((ref) => !used.has(ref) && !left.includes(ref));
  const [first] = ask.sources;
  const faults = [
    // With no way at all the answer names the sources and the type anyway.
    ...(routes.length === 0 ? [] : lost.map((ref) => `source ${ref.name}`)),
    ...routes.flatMap((route) => lostIn(route, ask.ops)),
    ...routes.flatMap(impossibleIn),
  ];
  if (routes.length > 0 && blocked.length > 0 && left.length === 0) {
    faults.push(`made although ${blocked.join()} is not possible`);
  }
  for (const { finish, parts } of routes) {
    const early = parts.some((part) => [...(part.before?.ops ?? []), ...part.ops].some(isLock));
    if (finish !== null && early) {
      faults.push('locked before the last step');
    }
    for (const { choice, sources } of parts) {
      const same = first !== undefined && first.format === ask.format;
      const isNew = ask.action === FileAction.CREATE;
      // Words nested in JSON, YAML, XML or TOML have no translating engine; rows and cells have one.
      const translates = typesOf(ask.ops).includes(FileOpType.TRANSLATE);
      const typed = translates ? SHEET_FORMATS : TABLE_EDIT_FORMATS;
      if (choice.lane === FileLane.WRITE && same && !isNew && typed.has(ask.format)) {
        faults.push('a table typed by a model');
      }
      // Two files compared or merged into letters is a program's work, whatever the word for it is.
      const pairs = ask.ops.some(
        ({ type }) => type === FileOpType.COMPARE || type === FileOpType.MAIL_MERGE,
      );
      const written = WRITER_KINDS.has(ask.format) || WRITTEN_AS_JSON_FORMATS.has(ask.format);
      if (
        isNew &&
        written &&
        sources.length > 0 &&
        choice.lane !== FileLane.WRITE &&
        !(choice.lane === FileLane.TRANSFORM && choice.action === FileAction.CREATE) &&
        !translates &&
        !pairs &&
        !joinsPages(ask)
      ) {
        faults.push('new content asked for, a conversion given');
      }
    }
  }
  return faults;
}

describe('nothing that was asked for disappears', () => {
  it.each(ACTIONS)(
    '%s: every source, type and operation',
    (action) => {
      const faults = new Map<string, string>();
      let asked = 0;
      let turn = 0;
      for (const sources of sourceSets()) {
        for (const format of FORMATS) {
          for (const ops of opSets()) {
            turn += 1;
            if (turn % EVERY !== 0) {
              continue;
            }
            const ask = { action, format, ops, sources };
            asked += 1;
            for (const fault of faultsOf(ask, routesFor(ask, undefined))) {
              const names = sources.map((ref) => ref.name).join('+');
              const example = `${action} ${names} -> ${format} [${typesOf(ops).join()}]`;
              faults.set(fault, faults.get(fault) ?? example);
            }
          }
        }
      }

      expect(asked).toBeGreaterThan(40_000);
      expect(Object.fromEntries(faults)).toEqual({});
    },
    600_000,
  );
});
