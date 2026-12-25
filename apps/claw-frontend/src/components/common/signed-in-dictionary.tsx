import { DictionaryExtension } from '@/lib/i18n/dictionary-extension';
import { loadRequestDictionary } from '@/lib/i18n/request-dictionary';

/**
 * The root layout hands the browser only the words public pages use. A layout
 * whose pages need the rest wraps them in this; signed-in pages receive in total
 * exactly what they did before.
 */
export async function SignedInDictionary({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.ReactElement> {
  const { rest } = await loadRequestDictionary();
  return <DictionaryExtension extension={rest}>{children}</DictionaryExtension>;
}
