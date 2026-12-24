import {
  EMAIL_MARK,
  EMAIL_TEXT,
  FILE_EXTENSION,
  FILE_URI_START,
  FIRST_WORD,
  NETWORK_PATH,
  PATH_MARK,
  PATH_SEPARATOR,
  POSIX_PATH,
  SCP_REPOSITORY,
  URL_MARK,
  URL_TEXT,
  WINDOWS_PATH,
} from '../constants/incident-sanitizer.constants';

/**
 * `C:\Users\Some Name\app\main.ts failed` becomes `[PATH].ts failed`. Everything up to the last separator goes, then
 * the word after it; only a known file extension is kept. A single `/word` is not a path that says anything.
 */
function reducePath(run: string): string {
  const separators = [...run.matchAll(PATH_SEPARATOR)];
  const last = separators.at(-1);
  if (last === undefined) return run;
  const isShortWord = separators.length < 2 && run.startsWith('/');
  if (isShortWord) return run;
  const after = run.slice(last.index + 1);
  const [name = ''] = FIRST_WORD.exec(after) ?? [];
  const [extension = ''] = FILE_EXTENSION.exec(name) ?? [];
  return `${PATH_MARK}${extension}${after.slice(name.length)}`;
}

/** Drive paths, `file:` addresses and network shares. A relative path names no user and stays. */
export function reduceWindowsPaths(text: string): string {
  return text
    .replace(FILE_URI_START, ' /')
    .replace(WINDOWS_PATH, reducePath)
    .replace(NETWORK_PATH, reducePath);
}

/** `/home/...` and `~/...`. Runs after `removeUrls`, so a URL path is never mistaken for a file path. */
export function reducePosixPaths(text: string): string {
  return text.replace(POSIX_PATH, reducePath);
}

/** A URL can hold a credential, a private host or a query; none is needed to group a failure, so all go. */
export function removeUrls(text: string): string {
  return text.replace(URL_TEXT, URL_MARK).replace(SCP_REPOSITORY, URL_MARK);
}

export function removeEmails(text: string): string {
  return text.replace(EMAIL_TEXT, EMAIL_MARK);
}
