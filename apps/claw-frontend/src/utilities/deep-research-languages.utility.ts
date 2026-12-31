/** The language's own name in the reader's interface language; the tag when the platform has no name. */
export function researchLanguageName(tag: string, locale: string): string {
  return new Intl.DisplayNames([locale], { type: 'language' }).of(tag) ?? tag;
}
