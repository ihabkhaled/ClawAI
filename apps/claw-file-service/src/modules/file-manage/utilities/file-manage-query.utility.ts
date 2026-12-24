/**
 * A file name as a user types it: composed form, no control or direction-override characters,
 * single spaces, no surrounding quotes. The zero-width joiners inside a word stay: Persian and Hindi
 * spelling and joined emoji use them.
 */
export function cleanFileQuery(raw: string): string {
  const visible = raw
    .replaceAll(/\s/gu, ' ')
    .replaceAll(/(?!\u200C|\u200D)[\p{Cc}\p{Cf}]/gu, '')
    .replaceAll(/ {2,}/gu, ' ')
    .normalize('NFC');
  return trimInvisible(trimInvisible(visible).replaceAll(/^["'«“]|["'»”]$/gu, ''));
}

/**
 * How a typed and a stored name are compared. A stored name keeps what the upload kept (the narrow
 * no-break space macOS puts before "PM", double spaces, joiners, direction marks); nobody can type
 * those reliably, so both sides lose them.
 */
export function foldFileName(name: string): string {
  return name
    .replaceAll(/\s/gu, ' ')
    .replaceAll(/[\p{Cc}\p{Cf}]/gu, '')
    .replaceAll(/ {2,}/gu, ' ')
    .normalize('NFC')
    .toLowerCase();
}

/** The database filter only narrows (and may read `%` and `_` as wildcards), so this decides. */
export function matchesFileQuery(filename: string, query: string): boolean {
  return foldFileName(filename).includes(foldFileName(query));
}

/** Drops spaces and joiners at both ends; linear, whatever the input. */
function trimInvisible(text: string): string {
  const characters = [...text];
  const isVisible = (character: string): boolean => !/[\s\u200C\u200D]/u.test(character);
  const first = characters.findIndex(isVisible);
  const trailing = [...characters].reverse().findIndex(isVisible);
  return first === -1 ? '' : characters.slice(first, characters.length - trailing).join('');
}
