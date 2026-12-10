import { type OAuthTokenFailureKind } from '../../../common/enums/oauth-token-failure-kind.enum';

/** A token request that did not give us a token. `detail` is a status or a code, never a body. */
export class OAuthTokenError extends Error {
  constructor(
    readonly kind: OAuthTokenFailureKind,
    readonly detail: string,
  ) {
    super(kind);
    this.name = 'OAuthTokenError';
  }
}
