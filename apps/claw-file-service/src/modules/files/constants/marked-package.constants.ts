/** The part that names an OpenDocument or EPUB package's own type. */
export const PACKAGE_MIMETYPE_PART = 'mimetype';

/** Top folders that hold macros in an OpenDocument file, lower-cased. */
export const ODF_MACRO_FOLDERS: ReadonlySet<string> = new Set(['basic', 'scripts']);

/** The part that holds the words of an OpenDocument file. */
export const ODF_CONTENT_ENTRY = 'content.xml';
