import { Locale } from '@/enums/locale.enum';

/** Section ids of `/features/files-from-chat`, in page order and the same in every language. */
export const FILES_FROM_CHAT_SECTION_IDS = {
  ASK: 'a-few-words-are-enough',
  CREATE: 'write-a-new-file',
  CONVERT: 'convert-what-you-have',
  EDIT: 'edit-the-file-itself',
  WHOLE_FILE: 'translate-compare-fill',
  DELIVERY: 'delivery-and-your-files',
  CHECKS: 'checked-before-you-get-it',
  LIMITS: 'limits-stated-plainly',
} as const;

/** Anchor of the example requests. Not a section of the copy: it is drawn after the first one. */
export const FEATURE_REQUEST_EXAMPLES_ID = 'example-requests';

/**
 * What people really type, one short request per site language. They stay in their own language on every
 * translation of the page, which is the point of showing them.
 */
export const FILE_REQUEST_EXAMPLES: Readonly<Record<Locale, string>> = {
  [Locale.EN]: 'png please',
  [Locale.AR]: 'هاتها mp3',
  [Locale.DE]: 'nur Seite 3 bis 5',
  [Locale.ES]: 'pásalo a excel',
  [Locale.FA]: 'کوچکش کن',
  [Locale.FR]: 'fusionne les deux',
  [Locale.HI]: 'इसका टेक्स्ट निकालो',
  [Locale.IT]: 'solo i primi 20 secondi',
  [Locale.JA]: '差分をファイルにして',
  [Locale.PT]: 'zipa tudo',
  [Locale.RU]: 'сделай презентацию',
  [Locale.TH]: 'แปลเป็นอังกฤษ',
  [Locale.ZH]: '做成 Excel 表格',
};
