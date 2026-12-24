/**
 * Words that say a message is about the objects of a connected platform (a repository, a branch, a
 * commit ...). They are the SECOND signal of "file work steps aside for a platform"; the first is
 * language-neutral (the platform's own name, or the last answered turn having used its tools).
 * Latin cues of four letters or fewer must be a whole word, a longer Latin cue matches at a word
 * start, and a cue in another script matches anywhere (those scripts glue prefixes to a noun).
 */

/** Actions on a platform's objects. Enough, alone, to leave a "make a txt file" wish to the platform. */
export const PLATFORM_ACTION_CUES: readonly string[] = [
  // English
  'commit',
  'push',
  'pull request',
  'merge',
  'branch',
  'repo',
  'repository',
  'git',
  // Spanish, French, Portuguese, Italian, German, Turkish
  'rama',
  'repositorio',
  'repositório',
  'dépôt',
  'branche',
  'ramo',
  'archivio',
  'zweig',
  'depo',
  // Arabic
  'مستودع',
  'ريبو',
  'فرع',
  'كوميت',
  'بوش',
  'طلب سحب',
  // Russian
  'репозитор',
  'ветк',
  'коммит',
  'пуш',
  // Chinese, Japanese, Korean, Hindi
  '仓库',
  '倉庫',
  '分支',
  '提交',
  '拉取请求',
  'リポジトリ',
  'ブランチ',
  'コミット',
  'プッシュ',
  'プルリクエスト',
  '저장소',
  '브랜치',
  '커밋',
  '푸시',
  'रेपो',
  'ब्रांच',
  'कमिट',
] as const;

/** Other objects of a platform. Count only when the message wishes no document of its own. */
export const PLATFORM_OBJECT_CUES: readonly string[] = [
  'issue',
  'ticket',
  'release',
  'tag',
  'workflow',
  'pipeline',
  'incidencia',
  'problème',
  'مشكلة',
  'تذكرة',
  'проблем',
  'тикет',
  '问题',
  '工单',
  '課題',
  'イシュー',
  '이슈',
  'इश्यू',
] as const;

/** The longest Latin cue that must stand as a whole word ("git" is not "github"). */
// invariant(unit): a short Latin cue inside a longer word names something else.
export const PLATFORM_SHORT_CUE_MAX_LETTERS = 4;

/**
 * Formats a repository can hold as ordinary text. A wish for one of these is left to the platform
 * when the message carries a platform action; any other supported format is a document wish.
 */
export const PLATFORM_HOLDABLE_FORMATS: ReadonlySet<string> = new Set([
  'txt',
  'md',
  'html',
  'csv',
  'json',
  'xml',
  'yaml',
  'yml',
]);

/** The attachment, link and stored-file handles of the file reading: a source of the user's own. */
export const OWN_SOURCE_HANDLE_PREFIXES: readonly string[] = ['ATT', 'FILE', 'LINK'] as const;
