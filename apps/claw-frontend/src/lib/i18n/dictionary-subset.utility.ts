import type { DictionarySplit, DictionaryTree } from '@/types/dictionary-split.types';

const isTree = (value: unknown): value is DictionaryTree =>
  typeof value === 'object' && value !== null;

const addGroup = (target: DictionaryTree, name: string, group: DictionaryTree): void => {
  if (Object.keys(group).length > 0) {
    target[name] = group;
  }
};

/** Cuts a dictionary in two along dot paths. Both parts together are the whole again. */
export function splitDictionary(
  tree: DictionaryTree,
  paths: ReadonlySet<string>,
  prefix = '',
): DictionarySplit {
  const listed: DictionaryTree = {};
  const rest: DictionaryTree = {};
  for (const [name, value] of Object.entries(tree)) {
    const path = prefix === '' ? name : `${prefix}.${name}`;
    if (paths.has(path)) {
      listed[name] = value;
    } else if (isTree(value)) {
      const child = splitDictionary(value, paths, path);
      addGroup(listed, name, child.listed);
      addGroup(rest, name, child.rest);
    } else {
      rest[name] = value;
    }
  }
  return { listed, rest };
}

export function mergeDictionaries(base: DictionaryTree, extension: DictionaryTree): DictionaryTree {
  const merged: DictionaryTree = { ...base };
  for (const [name, value] of Object.entries(extension)) {
    const current = merged[name];
    merged[name] = isTree(current) && isTree(value) ? mergeDictionaries(current, value) : value;
  }
  return merged;
}
