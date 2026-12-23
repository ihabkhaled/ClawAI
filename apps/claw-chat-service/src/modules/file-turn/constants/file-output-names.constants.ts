import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';

/**
 * What a file is called when it is made from several files, in the language of the chat: one word, with no
 * extension (the bytes give that). A file made from one file keeps that file's name, so these are only
 * for the files that have no single father: the joined file and the pack.
 */
export const FILE_OUTPUT_WORDS: Readonly<
  Record<ConfirmationLocale, { merged: string; archive: string }>
> = {
  en: { merged: 'merged', archive: 'archive' },
  ar: { merged: 'مدمج', archive: 'أرشيف' },
  de: { merged: 'zusammengeführt', archive: 'archiv' },
  es: { merged: 'combinado', archive: 'comprimido' },
  fa: { merged: 'ادغام', archive: 'آرشیو' },
  fr: { merged: 'fusionné', archive: 'archive' },
  hi: { merged: 'मर्ज', archive: 'आर्काइव' },
  it: { merged: 'unito', archive: 'archivio' },
  ja: { merged: '結合', archive: 'アーカイブ' },
  pt: { merged: 'unido', archive: 'compactado' },
  ru: { merged: 'объединено', archive: 'архив' },
  th: { merged: 'รวมไฟล์', archive: 'ไฟล์บีบอัด' },
  zh: { merged: '合并', archive: '压缩包' },
};

// invariant(naming): the render service takes a file name of at most 255 characters; the base keeps room for "-" and the language tag.
export const RENDER_NAME_BASE_MAX_CHARS = 200;

// invariant(naming): a BCP-47 tag is at most 35 characters; a longer one is no language and is left out of the name.
export const LANGUAGE_TAG_MAX_CHARS = 35;
