/** Why a request is refused before any work. */
export enum FileRefusal {
  UNSUPPORTED = 'unsupported',
  PROTECTED_CONTENT = 'protected_content',
  FRAUD = 'fraud',
  CREDENTIAL_HARVEST = 'credential_harvest',
  UNSAFE = 'unsafe',
}
