import {
  ANY_DIGIT,
  COLON_RUN,
  DOTTED_RUN,
  EMAIL_MARK,
  EMAIL_TEXT,
  FILE_EXTENSION,
  FILE_URI_START,
  FIRST_WORD,
  IP_MARK,
  IPV4_LOCAL,
  IPV4_PART_MAX,
  IPV4_PARTS,
  IPV6_GROUPS,
  IPV6_LOOPBACK,
  IPV6_SHORTENED,
  NETWORK_PATH,
  NON_DIGITS,
  PATH_MARK,
  PATH_SEPARATOR,
  PHONE_CANDIDATE,
  PHONE_DIGITS_MIN,
  PHONE_MARK,
  POSIX_PATH,
  SCP_REPOSITORY,
  TRAILING_COLON,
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

/** Four parts in a row that could be an address. A part that is not plain digits counts: when in doubt, mask. */
function holdsIpv4(run: string): boolean {
  let inRange = 0;
  return run.split('.').some((part) => {
    inRange = part === '' || Number(part) > IPV4_PART_MAX ? 0 : inRange + 1;
    return inRange >= IPV4_PARTS;
  });
}

/** `::` somewhere, or eight groups or more. `12:30:45` and `std::` have neither a digit beside `::` nor eight. */
function holdsIpv6(run: string): boolean {
  const address = run.replace(TRAILING_COLON, '');
  const isCandidate = address !== IPV6_LOOPBACK && ANY_DIGIT.test(address);
  return (
    isCandidate && (address.includes(IPV6_SHORTENED) || address.split(':').length >= IPV6_GROUPS)
  );
}

function isPhoneNumber(run: string): boolean {
  return run.replace(NON_DIGITS, '').length >= PHONE_DIGITS_MIN;
}

/** Network addresses and phone numbers say who and where, and no failure needs them to be grouped. */
export function removeContactDetails(text: string): string {
  return text
    .replace(DOTTED_RUN, (run) => (!IPV4_LOCAL.test(run) && holdsIpv4(run) ? IP_MARK : run))
    .replace(COLON_RUN, (run) => (holdsIpv6(run) ? IP_MARK : run))
    .replace(PHONE_CANDIDATE, (run) => (isPhoneNumber(run) ? PHONE_MARK : run));
}
