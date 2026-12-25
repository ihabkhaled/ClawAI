/** Why a translation was refused or failed; sent as `errorParams.reason` and translated. */
export enum TranslationReason {
  DISABLED = 'DISABLED',
  BAD_LANGUAGE = 'BAD_LANGUAGE',
  BUSY = 'BUSY',
  TOO_LARGE = 'TOO_LARGE',
  INVALID_FILE = 'INVALID_FILE',
  NOT_TEXT = 'NOT_TEXT',
  PROTECTED = 'PROTECTED',
  MACROS = 'MACROS',
  SIGNED = 'SIGNED',
  NOTHING_TO_TRANSLATE = 'NOTHING_TO_TRANSLATE',
  NO_ALLOWANCE = 'NO_ALLOWANCE',
  /** The plan's monthly usage limit (REQ-QUOTA-001). */
  USAGE_LIMIT = 'USAGE_LIMIT',
  METER_UNAVAILABLE = 'METER_UNAVAILABLE',
  MODEL_UNAVAILABLE = 'MODEL_UNAVAILABLE',
  SEGMENT_MISSING = 'SEGMENT_MISSING',
  UNCHANGED = 'UNCHANGED',
  VERIFY = 'VERIFY',
  TIMEOUT = 'TIMEOUT',
}

/** What was deliberately left in the source language. */
export enum TranslationNote {
  SHEET_NAMES_KEPT = 'SHEET_NAMES_KEPT',
  TABLE_HEADERS_KEPT = 'TABLE_HEADERS_KEPT',
  FORMULAS_UNCHECKED = 'FORMULAS_UNCHECKED',
  CHART_TEXT_KEPT = 'CHART_TEXT_KEPT',
  IMAGE_TEXT_KEPT = 'IMAGE_TEXT_KEPT',
  CODE_BLOCKS_KEPT = 'CODE_BLOCKS_KEPT',
}

export enum XmlTokenKind {
  OPEN = 'open',
  CLOSE = 'close',
  EMPTY = 'empty',
  TEXT = 'text',
}

export enum TextEncodingLabel {
  UTF8 = 'utf-8',
  UTF16LE = 'utf-16le',
  UTF16BE = 'utf-16be',
}

export enum TokenMeterAction {
  RESERVE = 'reserve',
  FINALIZE = 'finalize',
  RELEASE = 'release',
}
