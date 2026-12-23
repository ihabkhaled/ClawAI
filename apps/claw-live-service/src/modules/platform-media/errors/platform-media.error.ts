import type { PlatformMediaRefusal } from '../enums/platform-media-refusal.enum';

/** A refusal with its code and, for a limit, the number the user is told. */
export class PlatformMediaError extends Error {
  constructor(
    readonly code: PlatformMediaRefusal,
    readonly limit: number | null = null,
  ) {
    super(code);
    this.name = 'PlatformMediaError';
  }
}
