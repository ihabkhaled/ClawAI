import type { ReactNode } from 'react';

/** A dictionary, or a part of one: nested groups with translated strings at the ends. */
export type DictionaryTree = Record<string, unknown>;

export type DictionarySplit = {
  /** The listed paths: what every visitor receives. */
  listed: DictionaryTree;
  /** Everything else: added by the layouts behind the sign-in. */
  rest: DictionaryTree;
};

export type DictionaryExtensionProps = {
  extension: DictionaryTree;
  children: ReactNode;
};
