/** A counter-evidence query is added from this depth (a free slot only) ... */
export const CONTRADICTION_MIN_DEPTH = 2;
/** ... and from this depth it may take the last planned slot. */
export const CONTRADICTION_REPLACE_FROM_DEPTH = 3;
export const CONTRADICTION_KEYWORD_MIN = 3;
export const CONTRADICTION_KEYWORD_MAX = 8;
export const CONTRADICTION_DEFAULT_LANGUAGE = 'en';
/** "Fact check" as people search for it, per language. */
export const CONTRADICTION_SUFFIXES: ReadonlyMap<string, string> = new Map([
  ['en', 'fact check'],
  ['ar', 'حقيقة أم شائعة'],
  ['de', 'Faktencheck'],
  ['es', 'verificación de datos'],
  ['fa', 'راستی‌آزمایی'],
  ['fr', 'vérification des faits'],
  ['hi', 'फैक्ट चेक'],
  ['it', 'verifica dei fatti'],
  ['ja', 'ファクトチェック'],
  ['ko', '팩트체크'],
  ['pt', 'checagem de fatos'],
  ['ru', 'проверка фактов'],
  ['th', 'ตรวจสอบข้อเท็จจริง'],
  ['tr', 'doğrulama'],
  ['zh', '事实核查'],
]);
/** Words that frame a question but are not its topic. */
export const CONTRADICTION_QUESTION_WORDS: ReadonlySet<string> = new Set([
  'true',
  'false',
  'really',
  'correct',
  'claim',
  'is',
  'صحيح',
  'هل',
  'حقا',
  'vrai',
  'verdad',
  'verdade',
  'wahr',
  'stimmt',
  'vero',
]);
