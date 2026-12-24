import { FileAction, type FileIntent, type FileOp, FileOpType } from '@claw/shared-types';
import { fileUnderstandingSettings } from '../../settings/file-understanding.settings';
import type { FileManifest, FileUnderstandingLimits } from '../../types/file-understanding.types';
import type { PreviousTurnKind } from '../../types/turn-intent.types';
import { fallbackFileIntent } from '../../utilities/file-fallback.utility';
import { parseFileManifest } from '../../utilities/file-manifest.utility';

/**
 * What a user means, written before the first run, per language: `[message, chat, wanted]`.
 * chat: `none`, `text` (the last answer was text), or files joined with " + ": `att:` attached now,
 * `old:` from earlier with a text answer since, `made:` by the last answer, `link:`.
 * wanted: `chat`, `ATT1>png` (convert), `ATT1~png` (smaller), `new>pdf` (new content), a change of the
 * file itself (`ATT1:trim 0-10`, `ATT1:trim 5-`, `ATT1:pages 2-5`, `ATT1:drop 1-1`, `ATT1:rotate 90`,
 * `ATT1,ATT2:merge`, `ATT1:lock`, `ATT1:resize 800`), `FILE1:email`, or stored files (`pdf:email`,
 * `find:contract`, `delete:rent`).
 */
export type FileCase = readonly [message: string, chat: string, wanted: string];

const defaults = fileUnderstandingSettings;
export const limits: FileUnderstandingLimits = {
  enabled: true,
  maxOps: defaults.fileIntentMaxOps.default,
  maxSources: defaults.fileIntentMaxSources.default,
  askConfidence: defaults.fileIntentAskConfidencePercent.default / 100,
  fallbackMaxChars: defaults.fileFallbackMaxChars.default,
  fallbackMaxWords: defaults.fileFallbackMaxWords.default,
  fallbackMaxCreateWords: defaults.fileFallbackMaxCreateWords.default,
};
const HANDLES = new Map([
  ['att', 'ATT'],
  ['old', 'FILE'],
  ['made', 'FILE'],
  ['link', 'LINK'],
]);

export function contextOf(chat: string): {
  manifest: FileManifest;
  previousTurnKind?: PreviousTurnKind;
} {
  const counts = new Map<string, number>();
  const items = chat
    .split(' + ')
    .filter((part) => part.includes(':'))
    .map((part) => {
      const at = part.indexOf(':');
      const prefix = HANDLES.get(part.slice(0, at)) ?? '';
      const number = (counts.get(prefix) ?? 0) + 1;
      counts.set(prefix, number);
      return { handle: `${prefix}${String(number)}`, name: part.slice(at + 1) };
    });
  const manifest = parseFileManifest({ items }) as FileManifest;
  if (chat.includes('made:')) return { manifest, previousTurnKind: 'FILE' };
  const answered = chat === 'text' || chat.includes('old:');
  return answered ? { manifest, previousTurnKind: 'TEXT' } : { manifest };
}

function writtenOp(op: FileOp): string {
  switch (op.type) {
    case FileOpType.TRIM:
      return `trim ${String(op.startSec ?? '')}-${String(op.endSec ?? '')}`;
    case FileOpType.PAGES:
      return [
        op.drop === true ? 'drop' : 'pages',
        op.ranges.map(({ from, to }) => `${String(from)}-${String(to)}`).join(),
      ].join(' ');
    case FileOpType.ROTATE:
      return `rotate ${String(op.degrees)}`;
    case FileOpType.RESIZE:
      return `resize ${[op.width, op.height].filter((side) => side !== undefined).join('x')}`;
    case FileOpType.PASSWORD:
      return op.mode === 'add' ? 'lock' : 'unlock';
    default:
      return op.type;
  }
}

export function written(intent: FileIntent | null): string {
  if (intent === null) return 'chat';
  const { library } = intent;
  const which = intent.sources.join() || (library?.kind ?? library?.name ?? '');
  if (intent.action === FileAction.SEND_FILE) {
    return `${which}:${(intent.destination ?? '').toLowerCase()}`;
  }
  if (intent.action === FileAction.SEARCH_FILES) return `find:${which}`;
  if (intent.action === FileAction.DELETE_FILES) return `delete:${which}`;
  const [op] = intent.ops;
  if (op !== undefined && op.type !== FileOpType.COMPRESS) return `${which}:${writtenOp(op)}`;
  const format = intent.outputFormats.join();
  if (intent.action === FileAction.CREATE && intent.sources.length === 0) return `new>${format}`;
  return `${intent.sources.join()}${intent.action === FileAction.EDIT ? '~' : '>'}${format}`;
}

export const read = ([message, chat]: FileCase): string =>
  written(fallbackFileIntent({ message, ...contextOf(chat) }, limits));
