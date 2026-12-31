/** The sentence after the code. English on purpose: the frontend picks its localized text from the code. */
export const PDF_EMPTY_MESSAGE = 'The PDF file is empty (0 bytes).';
export const PDF_TEXT_NOT_STORED_MESSAGE = 'The text of this PDF could not be saved.';
export const PDF_PASSWORD_PROTECTED_MESSAGE =
  'The PDF is password protected, so its text cannot be read.';

/** The names of the database layer's errors; nothing else is treated as a database refusal. */
export const DATABASE_ERROR_NAMES: readonly string[] = [
  'SqlQueryError',
  'SqlConnectionError',
  'StructuredError',
  'RecordNotFoundError',
];

/** PostgreSQL refuses this character in text (22021). */
export const NUL_CHARACTER = String.fromCharCode(0);
