/* eslint-disable no-control-regex -- U+0001 is the separator `matchableText` puts between the two forms of a text. */
/** Query parameters that name a file or something to load. A search box (`q`, `search`) is not one. */
export const FILE_PARAMETERS: readonly string[] = [
  'attachment',
  'conf',
  'config',
  'dir',
  'directory',
  'doc',
  'document',
  'download',
  'f',
  'file',
  'file_name',
  'file_path',
  'filename',
  'filepath',
  'folder',
  'image',
  'img',
  'inc',
  'include',
  'lang',
  'layout',
  'load',
  'log',
  'module',
  'open',
  'page',
  'path',
  'read',
  'require',
  'resource',
  'source',
  'src',
  'template',
  'tpl',
  'uri',
  'url',
  'view',
];

/** Parameters that carry what a person typed into a search or message box. */
const SEARCH_VALUE =
  /([?&](?:q|query|search|term|keyword|keywords|s|text|message|prompt)=)[^&\u0001]*/g;

/** The same text with every search value removed. */
export function withoutSearchValues(text: string): string {
  return text.replace(SEARCH_VALUE, '$1');
}

/** A path on the server's own disk, as opposed to a page of the website. */
const SERVER_PATH =
  /\.\.\/|\betc\/(?:passwd|shadow)\b|\bproc\/self\/environ\b|\bwin\.ini\b|^(?:file:\/{1,3}|[a-z]:\/|\/)(?:etc|proc|root|windows|winnt|var\/run\/secrets)\/|\/\.ssh\//;

/**
 * True when a file-like parameter's VALUE is a server path. A sentence that mentions one
 * ("how to read /etc/passwd") has spaces in it, and a web address is not a file on disk.
 */
export function readsFileThroughParameter(query: string): boolean {
  return query.split(/[?&]/).some((pair) => {
    const equals = pair.indexOf('=');
    if (equals < 0) return false;
    const name = pair.slice(0, equals).split('[', 1)[0] ?? '';
    const value = pair.slice(equals + 1);
    if (!FILE_PARAMETERS.includes(name) || /\s/.test(value) || /^https?:/.test(value)) return false;
    return SERVER_PATH.test(value);
  });
}
