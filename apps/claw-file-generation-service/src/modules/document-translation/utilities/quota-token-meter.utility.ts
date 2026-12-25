import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpPost } from '../../../common/utilities';
import { TokenMeterAction } from '../enums/document-translation.enums';
import type {
  TokenReservation,
  TokenSettlement,
  TranslationTokenMeterPort,
} from '../types/document-translation.types';

async function post<T>(action: TokenMeterAction, body: unknown): Promise<T> {
  return httpPost<T>(`${AppConfig.get().AUTH_SERVICE_URL}/api/v1/internal/quota/${action}`, body, {
    headers: { Authorization: buildInterServiceAuthHeader() },
  });
}

/** The existing token metering of auth-service (the routes chat uses around a model call). */
export function createQuotaTokenMeter(): TranslationTokenMeterPort {
  return {
    reserve: async (userId, estimatedTokens, requestId) => {
      const { ok, estimate, reservationId, providerCostReached } = await post<TokenReservation>(
        TokenMeterAction.RESERVE,
        { userId, estimatedTokens, requestId },
      );
      // An auth-service that does not know named reservations answers an id nobody can use.
      return {
        ok,
        estimate,
        ...(reservationId === requestId ? { reservationId } : {}),
        ...(providerCostReached === true ? { providerCostReached } : {}),
      };
    },
    finalize: (usage) => post<TokenSettlement>(TokenMeterAction.FINALIZE, usage),
    release: (userId, estimatedTokens, _holdId, reservationId) =>
      post<TokenSettlement>(TokenMeterAction.RELEASE, { userId, estimatedTokens, reservationId }),
  };
}
