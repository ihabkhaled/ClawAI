import { type OAuthDiscoveryFailure } from '../../../common/enums/oauth-discovery-failure.enum';

/** Discovery could not finish. Only a code: no URL, header or body text, so nothing hostile reaches a log. */
export class OAuthDiscoveryError extends Error {
  constructor(readonly failure: OAuthDiscoveryFailure) {
    super(failure);
    this.name = 'OAuthDiscoveryError';
  }
}
