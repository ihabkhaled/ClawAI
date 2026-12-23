export enum EditOpKind {
  REPLACE_TEXT = 'replace_text',
  SET_PARAGRAPH = 'set_paragraph',
  DELETE_PARAGRAPH = 'delete_paragraph',
  INSERT_AFTER = 'insert_after',
  APPEND_TABLE_ROW = 'append_table_row',
  SET_CELL = 'set_cell',
  APPEND_ROWS = 'append_rows',
  DELETE_ROWS = 'delete_rows',
  DELETE_COLUMNS = 'delete_columns',
  FREEZE_PANES = 'freeze_panes',
}

/** Sent as `errorParams.reason`; translated in office-edit-translations.ts. */
export enum EditReason {
  MACRO_OR_ACTIVE_CONTENT = 'macro_or_active_content',
  EXTERNAL_LINK = 'external_link',
  SIGNED = 'signed_document',
  ENCRYPTED = 'encrypted',
  UNREADABLE = 'unreadable_package',
  EMPTY = 'empty',
  BAD_PLAN = 'bad_plan',
  NOTHING_TO_CHANGE = 'nothing_to_change',
  TARGET_NOT_FOUND = 'target_not_found',
  TARGET_AMBIGUOUS = 'target_ambiguous',
  WRONG_DOCUMENT_TYPE = 'wrong_document_type',
  UNSUPPORTED_STRUCTURE = 'unsupported_structure',
  UNSAFE_FORMULA = 'unsafe_formula',
}
