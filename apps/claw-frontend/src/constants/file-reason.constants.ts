const REASONS = 'chat.fileCard.reasons';
const OCR = 'chat.fileCard.ocr';

const same = (root: string, codes: readonly string[]): Array<[string, string]> =>
  codes.map((code) => [code, `${root}.${code}`]);

const all = (key: string, codes: readonly string[]): Array<[string, string]> =>
  codes.map((code) => [code, `${REASONS}.${key}`]);

/**
 * The sentence for each `errorParams.reason` (or `check`) a file service sends beside an error code. The codes come
 * from the convert worker's engines, file-generation-service and file-service. A code that is not here keeps the
 * plain sentence of its error code, so a new one is never shown raw.
 */
export const FILE_REASON_KEYS: ReadonlyMap<string, string> = new Map([
  // Work the user stopped.
  ...same(REASONS, ['stopped']),
  // Tables and data files.
  ...all('unreadable', [
    'unreadable',
    'encoding',
    'binary',
    'syntax',
    'not_a_spreadsheet',
    'archive',
    'workbook',
    'not_parquet',
    'parquet',
  ]),
  ...all('noData', ['empty']),
  ...all('unsafe', ['active_content', 'xml_dtd', 'yaml_tag']),
  ...all('notInFile', [
    'column',
    'sheet',
    'comparator',
    'split',
    'merge_order',
    'operation',
    'value_type',
    'toml_shape',
  ]),
  ...all('emptyResult', ['empty_result']),
  ...all('chooseSheet', ['choose_sheet']),
  ...all('noCommonColumns', ['no_common_columns']),
  ...all('formulaValues', ['formula_values']),
  ...all('parquetCompression', ['parquet_codec']),
  // Mail merge.
  ...same(REASONS, [
    'needs_template_and_table',
    'no_placeholders',
    'empty_value',
    'value_too_long',
    'no_rows',
    'bad_table',
    'bad_template',
    'broken_placeholder',
    'placeholder_in_markup',
    'field_rule',
    'combined_header_field',
    'combined_off',
  ]),
  // Office edits.
  ...same(REASONS, [
    'macro_or_active_content',
    'external_link',
    'signed_document',
    'encrypted',
    'unreadable_package',
    'bad_plan',
    'nothing_to_change',
    'target_not_found',
    'target_ambiguous',
    'wrong_document_type',
    'unsupported_structure',
    'unsafe_formula',
  ]),
  // PDF and comparison.
  ...same(REASONS, [
    'no_form_fields',
    'unknown_field',
    'field_value_rejected',
    'script_not_supported',
    'form_data_invalid',
    'no_text_layer',
    'page_out_of_range',
    'no_pages_left',
    'order_incomplete',
    'nothing_to_split',
    'already_compact',
    'password_unusable',
    'watermark_unusable',
    'one_file_only',
    'two_files',
  ]),
  ['NEW_PASSWORD_UNSUPPORTED', 'archive.results.NEW_PASSWORD_UNSUPPORTED'],
  // Reading scans and photos.
  ['ocr_no_text', `${OCR}.noText`],
  ['ocr_confidence', `${OCR}.tooUncertain`],
  ['ocr_no_table', `${OCR}.noTable`],
  ['ocr_language_missing', `${OCR}.languageMissing`],
  ['already_searchable', `${OCR}.alreadySearchable`],
  ['animated_image', `${OCR}.animatedImage`],
  // Document translation.
  ...same(REASONS, [
    'BAD_LANGUAGE',
    'INVALID_FILE',
    'NOT_TEXT',
    'PROTECTED',
    'MACROS',
    'SIGNED',
    'NOTHING_TO_TRANSLATE',
    'NO_ALLOWANCE',
    'METER_UNAVAILABLE',
    'MODEL_UNAVAILABLE',
    'SEGMENT_MISSING',
    'UNCHANGED',
    'VERIFY',
  ]),
  // The plan's monthly usage limit (REQ-QUOTA-001): the same sentence chat shows.
  ['USAGE_LIMIT', 'chat.limits.planUsageBody'],
  // Calendar, subtitle, book and 3D files.
  ...same(REASONS, [
    'timingUnavailable',
    'cueCountChanged',
    'shiftLosesCues',
    'invalidSpec',
    'invalidFile',
    'notText',
    'unknownTimeZone',
    'bannedCommand',
    'unbalanced',
    'notWatertight',
    'bodiesOverlap',
    'protected',
  ]),
  // Website and code projects.
  ...same(REASONS, [
    'INCOMPLETE',
    'UNSAFE_PATH',
    'VERIFY_FAILED',
    'UNSUPPORTED_DELIVERABLE',
    'REFUSED_UNSAFE',
    'SOURCE_CORRUPT',
    'MANIFEST_INVALID',
    'CRASHED',
  ]),
  // Diagrams and charts.
  ...all('chartNoData', ['no_data']),
  ...all('chartBadColumn', ['bad_column']),
  ...all('chartPieNegative', ['pie_negative']),
  ...all('chartPieSlices', ['pie_slices']),
  ...all('barcodeInvalid', ['barcode']),
  // file-service, before a job starts.
  ...all('filesNotAllowed', ['files_not_allowed']),
  ...all('alreadyRunning', ['already_running']),
  ...all('alreadyFinished', ['already_finished']),
  // auth-service, when the plan refuses.
  ...all('notInPlan', ['FEATURE_DISABLED']),
  ...all('userFull', ['user_full']),
  ...all('serviceFull', ['service_full']),
  ...all('permissionsUnread', ['permissions_unread']),
]);

/** auth-service refuses new jobs after too many failed ones, and marks that refusal with this `window`. */
export const FILE_FAILURE_WINDOW = 'HOUR';

/** The `feature` of a file-limit refusal for file work done without an AI (chat-service). */
export const FILE_TASK_FEATURE = 'FILE_TRANSFORM';

/** Mail merge and PDF forms both answer `unknown_field`; only mail merge lists the fields. */
export const FILE_TEMPLATE_FIELD_KEY = `${REASONS}.template_field`;

const ISSUES = 'chat.fileCard.issues';

/** The sentence for each problem a project check finds (`resultInfo.issues[].kind`). */
export const FILE_PROJECT_ISSUE_KEYS: ReadonlyMap<string, string> = new Map([
  ['missing', `${ISSUES}.missing`],
  ['no_readme', `${ISSUES}.missing`],
  ['no_entry', `${ISSUES}.missing`],
  ['unclosed', `${ISSUES}.unfinished`],
  ['empty', `${ISSUES}.unfinished`],
  ['placeholder', `${ISSUES}.unfinished`],
  ['undeclared', `${ISSUES}.undeclared`],
  ['bad_path', `${ISSUES}.badPath`],
  ['binary', `${ISSUES}.notText`],
  ['lockfile', `${ISSUES}.notText`],
  ['secret', `${ISSUES}.secret`],
  ['install_hook', 'chat.fileCard.notes.installHooks'],
  ['credential_form', `${ISSUES}.credentialForm`],
  ['syntax', `${ISSUES}.syntax`],
  ['broken_link', `${ISSUES}.brokenLink`],
  ['undeclared_package', `${ISSUES}.undeclaredPackage`],
  ['external_asset', 'chat.fileCard.notes.externalAssets'],
  ['not_rtl', `${ISSUES}.notRtl`],
]);

/** Notes beside a finished file that the reader is told, by the code the engine sends. */
export const FILE_NOTE_CODES: ReadonlySet<string> = new Set([
  'text_only',
  'whitespace',
  'values_only',
  'columns_reordered',
  'rows_reordered',
  'keys_reordered',
  'SHEET_NAMES_KEPT',
  'TABLE_HEADERS_KEPT',
  'FORMULAS_UNCHECKED',
  'CHART_TEXT_KEPT',
  'IMAGE_TEXT_KEPT',
  'CODE_BLOCKS_KEPT',
  'timeZoneUsed',
  'notebookNotRun',
  'texNotCompiled',
  'stlUnitsMm',
  'subtitleStartClamped',
]);

/**
 * The unit word of each limit name an engine sends in `errorParams.limit` (or in `what` or `check`, beside a number);
 * a name ending in `Bytes` is a size.
 */
export const FILE_LIMIT_UNITS: ReadonlyMap<string, string> = new Map([
  ['pages', 'pages'],
  ['rows', 'rows'],
  ['columns', 'columns'],
  ['cells', 'cells'],
  ['tables', 'tables'],
  ['lines', 'lines'],
  ['differences', 'differences'],
  ['pixels', 'pixels'],
  ['totalPixels', 'pixels'],
  ['pixelsPerSide', 'pixels'],
  ['videoHeight', 'pixels'],
  ['cropWidth', 'pixels'],
  ['cropHeight', 'pixels'],
  ['cropRight', 'pixels'],
  ['cropBottom', 'pixels'],
  ['png_size', 'pixels'],
  ['outputEdge', 'pixels'],
  ['inputFiles', 'files'],
  ['outputFiles', 'files'],
  ['mergeInputs', 'files'],
  ['splitParts', 'files'],
  ['entries', 'items'],
  ['fields', 'items'],
  ['frames', 'items'],
  ['operations', 'items'],
  ['outputFormats', 'items'],
  ['pictures', 'items'],
  ['placeholders', 'items'],
  ['slides', 'items'],
  ['sheets', 'sheets'],
  ['millimetres', 'millimetres'],
  ['streams', 'items'],
  ['subtitleCues', 'items'],
  ['svgElements', 'items'],
  ['svgAttributes', 'items'],
  ['yamlAliases', 'items'],
  ['nodes', 'items'],
  ['edges', 'items'],
  ['series', 'items'],
  ['points', 'items'],
  ['cellChars', 'characters'],
  ['cellCharacters', 'characters'],
  ['valueChars', 'characters'],
  ['label_chars', 'characters'],
  ['passwordChars', 'characters'],
  ['durationSec', 'seconds'],
  ['gifDurationSec', 'seconds'],
  ['atSec', 'seconds'],
  ['startSec', 'seconds'],
  ['trimStartSec', 'seconds'],
  ['trimEndSec', 'seconds'],
]);

/** A limit sent by name (`pages`) instead of by number. */
export const FILE_LIMIT_NAME = /^[a-z][A-Za-z]*$/u;

/** `{field}` left in a sentence because the server sent no value for it. `{{Name}}` is a written example. */
export const FILE_UNFILLED_PLACEHOLDER = /(?<!\{)\{\w+\}(?!\})/u;
