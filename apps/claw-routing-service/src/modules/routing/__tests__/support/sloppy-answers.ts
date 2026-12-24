import type { FileIntent } from '@claw/shared-types';

const range = (text: string): number[] => text.split('-').filter(Boolean).map(Number);

function opOf(change: string): Record<string, unknown> {
  const [name = '', value = ''] = change.split(' ');
  const [from = 0, to = 0] = range(value);
  const [width, height] = value.split('x').map(Number);
  switch (name) {
    case 'trim':
      return value.endsWith('-')
        ? { type: 'trim', startSec: from }
        : { type: 'trim', startSec: from, endSec: to };
    case 'pages':
      return { type: 'pages', ranges: [{ from, to }] };
    case 'drop':
      return { type: 'pages', ranges: [{ from, to }], drop: true };
    case 'rotate':
      return { type: 'rotate', degrees: from };
    case 'resize':
      return { type: 'resize', width, ...(height === undefined ? {} : { height }) };
    case 'lock':
      return { type: 'password', mode: 'add', passwordRef: 'SECRET_1' };
    default:
      return { type: name };
  }
}

/** `ATT1:rotate 90`, `FILE1:email`, `pdf:email`, `find:contract`, `delete:rent`. */
function changeAnswer(wanted: string): Partial<FileIntent> {
  const at = wanted.indexOf(':');
  const from = wanted.slice(0, at);
  const what = wanted.slice(at + 1);
  const sources = /^(?:ATT|FILE)\d/u.test(from) ? from.split(',') : [];
  if (from === 'find' || from === 'delete') {
    return {
      action: `${from === 'find' ? 'search' : 'delete'}_files`,
      library: { name: what },
    } as never;
  }
  if (what === 'email') {
    const library = sources.length === 0 ? { library: { kind: from } } : {};
    return { action: 'send_file', sources, destination: 'EMAIL', ...library } as never;
  }
  return { action: 'edit', sources, outputFormats: ['same'], ops: [opOf(what)] } as never;
}

/** What a good model answers for a row: `ATT1>png`, `ATT1~jpg`, `new>pdf`, `THREAD>pdf`, or a change. */
export function goodAnswer(wanted: string): Partial<FileIntent> {
  if (wanted.includes(':')) {
    return { sources: [], outputFormats: [], ops: [], ...changeAnswer(wanted) };
  }
  const [, from = '', sign = '', format = ''] = /^([^>~]+)([>~])(.+)$/u.exec(wanted) ?? [];
  const sources = (from === 'new' ? [] : from.split(',')) as FileIntent['sources'];
  if (sign === '~') {
    return {
      action: 'edit',
      sources,
      outputFormats: ['same'],
      ops: [{ type: 'compress' }],
    } as never;
  }
  const slides = from === 'THREAD' && format === 'pptx';
  const makes = from === 'new' || slides ? 'create' : 'convert';
  return {
    action: format === 'zip' ? 'archive' : makes,
    sources,
    outputFormats: [format],
    ops: [],
  } as never;
}

const SPOKEN = new Map([
  ['docx', 'Microsoft Word'],
  ['xlsx', 'Excel'],
  ['pptx', 'PowerPoint'],
  ['jpg', '.JPEG'],
]);

const SWAPPED = new Map<unknown, string>([
  ['convert', 'edit'],
  ['edit', 'convert'],
]);

type Answer = Record<string, unknown>;
type Slip = (good: Answer) => Answer;

/** Ways a model gets the shape wrong while it understood the request. */
export const SLIPS: Readonly<Record<string, Slip>> = {
  'null for everything it was not told': (good) => ({
    ...good,
    ops: (good['ops'] as object[])
      .map((op) => ({ ...op, quality: null }))
      .filter((op) => 'type' in op),
    ambiguity: null,
    refusal: null,
    library: good['library'] ?? null,
    destination: good['destination'] ?? null,
    reply: null,
    language: null,
  }),
  'the name of the program as the format': (good) => ({
    ...good,
    outputFormats: (good['outputFormats'] as string[]).map((name) =>
      name === 'same' ? 'Same' : (SPOKEN.get(name) ?? `.${name.toUpperCase()}`),
    ),
  }),
  'capitals in the action': (good) => ({ ...good, action: String(good['action']).toUpperCase() }),
  'no source': (good) => ({ ...good, sources: [] }),
  'a source that is not there': (good) => ({
    ...good,
    sources: (good['sources'] as string[]).length === 0 ? [] : ['FILE9'],
  }),
  'a bare value instead of a list': (good) => ({
    ...good,
    sources: (good['sources'] as string[])[0] ?? [],
    outputFormats: (good['outputFormats'] as string[])[0] ?? [],
  }),
  'keys nobody asked for': (good) => ({ ...good, reason: 'the user wants it', filename: 'x' }),
  'edit and convert mixed up': (good) => ({
    ...good,
    action: SWAPPED.get(good['action']) ?? good['action'],
  }),
  'the change left out': (good) => ({ ...good, ops: [] }),
  'the language in words': (good) => ({ ...good, language: 'Egyptian Arabic' }),
  'an operation with a key too many': (good) => ({
    ...good,
    ops: (good['ops'] as object[]).map((op) => ({ ...op, unit: 'default' })),
  }),
  'an empty question': (good) => ({ ...good, ambiguity: {}, reply: '' }),
};

/** Ways a model says "this is a file job" and nothing else. */
export const EMPTY_FILES: Readonly<Record<string, unknown>> = {
  'no file part': undefined,
  null: null,
  'an empty object': {},
  'a null action': { action: null, sources: null },
  'a change of nothing': { action: 'edit', sources: [], outputFormats: [], ops: [] },
  'a conversion to nothing': { action: 'convert', sources: null, outputFormats: null },
  'a question without words': { action: 'ask', ambiguity: { missing: 'value' } },
  'an action that does not exist': { action: 'process' },
};

/** Ways a model says "plain chat" with leftovers in it. */
export const CHAT_SLIPS: Readonly<Record<string, unknown>> = {
  'no file part': undefined,
  null: null,
  'an empty object': {},
  'a null action': { action: null, sources: null, outputFormats: null },
  'answer_only with formats and sources': {
    action: 'answer_only',
    sources: ['ATT1'],
    outputFormats: ['pdf'],
    ops: [{ type: 'compress' }],
  },
  'answer_only with a refusal': { action: 'answer_only', refusal: 'unsupported', reply: 'no' },
  'an action that does not exist': { action: 'none' },
};
