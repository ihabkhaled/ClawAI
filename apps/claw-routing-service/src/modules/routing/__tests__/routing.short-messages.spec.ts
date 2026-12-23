import { describe, expect, it } from 'vitest';
import edits from '../../../../../../tools/file-cases/short/short-edits.json';
import groups from '../../../../../../tools/file-cases/short/short-messages.json';
import { fallbackFileIntent } from '../utilities/file-fallback.utility';
import { contextOf, type FileCase, limits, read } from './support/file-case';

/** Tiny messages in 40 languages as people type them, then short changes of a file and what looks like one. */
describe.each([...Object.entries(groups), ...Object.entries(edits)])(
  'short messages without a model: %s',
  (_language, { rows }) => {
    it.each(rows as unknown as FileCase[])('%s (%s) means %s', (message, chat, wanted) => {
      expect(read([message, chat, wanted])).toBe(wanted);
    });
  },
);

describe.each(Object.entries(edits))(
  'a change is answered in the language it is asked in: %s',
  (_group, table) => {
    const requests = (table.rows as unknown as FileCase[]).filter(
      ([, , wanted]) => wanted !== 'chat' && !wanted.endsWith('>pdf'),
    );

    it.each(requests)('%s (%s) means %s', (message, chat) => {
      const intent = fallbackFileIntent({ message, ...contextOf(chat) }, limits);
      expect(intent?.language).toBe(table.reply);
    });
  },
);
