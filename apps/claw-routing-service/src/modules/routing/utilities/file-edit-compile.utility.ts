import type {
  FileEditVocabulary,
  FileEditWord,
  FileEditWordClass,
} from '../types/file-edit-words.types';
import { soundOf } from './file-lexicon.utility';
import { normalizeFileText } from './file-normalize.utility';

function listOf(words = ''): string[] {
  return words.split(',').map((word) => word.trim());
}

/** One vocabulary as a flat list. A word listed twice keeps its first class. */
export function compileEditWords({
  endings,
  numbers,
  ...lists
}: FileEditVocabulary): Map<string, FileEditWord> {
  const words = new Map<string, FileEditWord>();
  const add = (form: string, word: FileEditWord): void => {
    const key = normalizeFileText(form);
    if (key !== '' && !words.has(key)) words.set(key, word);
  };
  for (const [kind, list] of Object.entries(lists) as [FileEditWordClass, string][]) {
    for (const word of listOf(list)) {
      if (!word.endsWith('~')) {
        add(word.replace('!', ''), { kind, object: word.endsWith('!') });
        continue;
      }
      const stem = word.slice(0, -1);
      for (const end of listOf(endings?.object)) add(stem + end, { kind, object: true });
      for (const end of listOf(endings?.plain)) add(stem + end, { kind, object: false });
    }
  }
  for (const pair of listOf(numbers).filter(Boolean)) {
    const at = pair.lastIndexOf(' ');
    const value = Number(pair.slice(at + 1));
    add(pair.slice(0, at), { kind: 'number', object: false, value });
  }
  return words;
}

/** The same by how the words sound, for Franco-Arabic: "leffaha" and "lefha" are one word. */
export function compileEditSounds(vocabulary: FileEditVocabulary): Map<string, FileEditWord> {
  return new Map(
    [...compileEditWords(vocabulary)].reverse().map(([word, read]) => [soundOf(word), read]),
  );
}
