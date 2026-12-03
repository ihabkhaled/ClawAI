/** Why a linked recording was not transcribed. Each has one fixed sentence for the user. */
export enum SpeechRefusal {
  SWITCHED_OFF = 'SWITCHED_OFF',
  NOT_IN_PLAN = 'NOT_IN_PLAN',
  MONTH_USED = 'MONTH_USED',
  PLAN_UNREADABLE = 'PLAN_UNREADABLE',
  PLATFORM_BUDGET = 'PLATFORM_BUDGET',
  MONEY_BUDGET = 'MONEY_BUDGET',
  UNAVAILABLE = 'UNAVAILABLE',
  FETCH_ALLOWANCE = 'FETCH_ALLOWANCE',
  REFUSED_SITE = 'REFUSED_SITE',
  DOMAIN_POLICY = 'DOMAIN_POLICY',
  ROBOTS = 'ROBOTS',
  UNSAFE_ADDRESS = 'UNSAFE_ADDRESS',
  SITE_REFUSED = 'SITE_REFUSED',
  NOT_MEDIA = 'NOT_MEDIA',
  TOO_LARGE = 'TOO_LARGE',
  TOO_LONG = 'TOO_LONG',
  UNREACHABLE = 'UNREACHABLE',
  UNREADABLE = 'UNREADABLE',
  NO_SPEECH = 'NO_SPEECH',
  TRANSCRIPTION_FAILED = 'TRANSCRIPTION_FAILED',
  /** file-service's security pipeline refused the bytes (ADR-262): infected or blocked. */
  SAFETY_BLOCKED = 'SAFETY_BLOCKED',
  /** file-service's virus scanner could not be reached (ADR-262): transient, never cached. */
  SCANNER_UNAVAILABLE = 'SCANNER_UNAVAILABLE',
}
