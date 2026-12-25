'use client';

import { useMemo } from 'react';

import { useLocale } from '@/hooks/use-locale';
import type { DictionaryExtensionProps } from '@/types/dictionary-split.types';
import type { LocaleContextValue, TranslationDictionary } from '@/types/i18n.types';

import { mergeDictionaries } from './dictionary-subset.utility';
import { LocaleContext } from './locale-context';

/** Adds the rest of the dictionary below the root provider, which holds the public part only. */
export function DictionaryExtension({
  extension,
  children,
}: DictionaryExtensionProps): React.ReactElement {
  const parent = useLocale();
  const value = useMemo<LocaleContextValue>(
    () => ({
      ...parent,
      dictionary: mergeDictionaries(parent.dictionary, extension) as TranslationDictionary,
    }),
    [parent, extension],
  );
  return <LocaleContext value={value}>{children}</LocaleContext>;
}
