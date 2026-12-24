export enum ChangeKind {
  ADDED = 'added',
  REMOVED = 'removed',
  CHANGED = 'changed',
}

/** What the report says it did not compare, or saw and did not count as a difference. */
export enum CompareNote {
  TEXT_ONLY = 'text_only',
  WHITESPACE = 'whitespace',
  VALUES_ONLY = 'values_only',
  COLUMNS_REORDERED = 'columns_reordered',
  ROWS_REORDERED = 'rows_reordered',
  KEYS_REORDERED = 'keys_reordered',
}

export enum CompareReason {
  TWO_FILES = 'two_files',
  NO_TEXT_LAYER = 'no_text_layer',
  UNREADABLE = 'unreadable',
}

export enum SourceKind {
  LINES = 'lines',
  TABLES = 'tables',
  TREE = 'tree',
}

export enum DiffType {
  SAME = 'same',
  REMOVE = 'remove',
  INSERT = 'insert',
}
