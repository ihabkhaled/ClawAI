import { Injectable } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';
import { decryptWithAad, encryptWithAad } from '@claw/shared-utilities';

import { AppConfig } from '../../../../app/config/app.config';
import { HighlightError } from '../../contracts/errors/highlight.error';

/**
 * Seals tokens, the PKCE verifier, the upload session address and the OAuth secret with
 * ENCRYPTION_KEY, each bound to its row. Without a key nothing is stored and uploads stay off.
 */
@Injectable()
export class HighlightYoutubeSealerService {
  isReady(): boolean {
    return this.key() !== null;
  }

  seal(plaintext: string, aad: string): string {
    const key = this.key();
    if (key === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_NOT_CONFIGURED);
    }
    return encryptWithAad(plaintext, key, aad);
  }

  /** Null for a missing key, another row's value or altered bytes. */
  open(cipher: string, aad: string): string | null {
    const key = this.key();
    if (key === null) return null;
    try {
      return decryptWithAad(cipher, key, aad);
    } catch {
      return null;
    }
  }

  private key(): string | null {
    const key = AppConfig.get().ENCRYPTION_KEY;
    return typeof key === 'string' ? key : null;
  }
}
