import { Injectable } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { HttpMethod } from '@claw/shared-types';
import { httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { paymentSettingsRegistry } from '../../tunable-settings/settings/payment.settings';
import { creditWalletSchema } from '../schemas/credit-wallet.schema';
import { type CreditWalletBalance } from '../types/refund.types';

const WALLET_PATH = '/api/v1/internal/credit/wallet';

@Injectable()
export class CreditWalletClient {
  constructor(private readonly settings: CachedSettingsReader) {}

  /** Throws when auth cannot be reached or its answer is unusable. No balance is ever assumed. */
  async read(userId: string): Promise<CreditWalletBalance> {
    const config = AppConfig.get();
    const response = await httpRequest<unknown>({
      url: `${config.AUTH_SERVICE_URL}${WALLET_PATH}/${encodeURIComponent(userId)}`,
      method: HttpMethod.GET,
      headers: { Authorization: `Service ${config.INTER_SERVICE_AUTH_TOKEN}` },
      timeoutMs: this.settings.get(paymentSettingsRegistry.settings.creditBalanceTimeoutMs),
    });
    if (!response.ok) {
      throw new Error(`auth-service returned status=${String(response.status)}`);
    }
    return creditWalletSchema.parse(response.data);
  }
}
