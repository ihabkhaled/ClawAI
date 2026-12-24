/** `errorParams.reason` of a mail-merge refusal or missed row; translated by the client. */
export enum MailMergeReason {
  NEEDS_TEMPLATE_AND_TABLE = 'needs_template_and_table',
  NO_PLACEHOLDERS = 'no_placeholders',
  UNKNOWN_FIELD = 'unknown_field',
  EMPTY_VALUE = 'empty_value',
  VALUE_TOO_LONG = 'value_too_long',
  NO_ROWS = 'no_rows',
  BAD_TABLE = 'bad_table',
  BAD_TEMPLATE = 'bad_template',
  BROKEN_PLACEHOLDER = 'broken_placeholder',
  PLACEHOLDER_IN_MARKUP = 'placeholder_in_markup',
  FIELD_RULE = 'field_rule',
  COMBINED_HEADER_FIELD = 'combined_header_field',
  COMBINED_OFF = 'combined_off',
}
