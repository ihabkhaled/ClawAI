/** `errorParams.reason`: what exactly went wrong, translated in pdf-translations.ts. */
export enum PdfReason {
  NO_FORM_FIELDS = 'no_form_fields',
  UNKNOWN_FIELD = 'unknown_field',
  FIELD_VALUE_REJECTED = 'field_value_rejected',
  SCRIPT_NOT_SUPPORTED = 'script_not_supported',
  FORM_DATA_INVALID = 'form_data_invalid',
  NO_TEXT_LAYER = 'no_text_layer',
  PAGE_OUT_OF_RANGE = 'page_out_of_range',
  NO_PAGES_LEFT = 'no_pages_left',
  ORDER_INCOMPLETE = 'order_incomplete',
  NOTHING_TO_SPLIT = 'nothing_to_split',
  ALREADY_COMPACT = 'already_compact',
  PASSWORD_UNUSABLE = 'password_unusable',
  ONE_FILE_ONLY = 'one_file_only',
  WATERMARK_UNUSABLE = 'watermark_unusable',
}
