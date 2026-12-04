import type { MediaLinkFailureCode } from '@claw/shared-types';

/** Why a link could not be read. It carries the answer's code only: never a link or a tool's text. */
export class MediaLinkError extends Error {
  constructor(readonly code: MediaLinkFailureCode) {
    super(code);
    this.name = 'MediaLinkError';
  }
}
