/** Why a source got its score. Every score carries at least one reason: never a bare number. */
export enum CredibilityReason {
  PUBLISHER_CLASS = 'PUBLISHER_CLASS',
  PAGE_READ = 'PAGE_READ',
  SNIPPET_ONLY = 'SNIPPET_ONLY',
  PAGE_NOT_READABLE = 'PAGE_NOT_READABLE',
  DATED = 'DATED',
  COPY_OF_ANOTHER_SOURCE = 'COPY_OF_ANOTHER_SOURCE',
  INSTRUCTIONS_IN_PAGE = 'INSTRUCTIONS_IN_PAGE',
}
