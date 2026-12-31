import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { HttpMethod, type ModelCostRates } from '@claw/shared-types';
import { declaredHost, httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { BusinessException } from '../../../common/errors/business.exception';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import {
  DEEP_REPORT_FUNDING_MESSAGE_KEY,
  DEEP_REPORT_RATE_PATH,
  DEEP_REPORT_RATES_UNAVAILABLE_CODE,
} from '../constants/deep-report-funding.constants';
import {
  deepReportRatesAnswerSchema,
  deepReportRatesSchema,
} from '../schemas/deep-report-rates.schema';
import { DeepAdmissionLimitsService } from '../services/deep-admission-limits.service';

/**
 * What a report model costs, from routing-service. Null = it has no price of its own (none, or a stand-in's), so the
 * job never pays for it. No answer is a 503: the writer tries again later and nothing is granted on a guess.
 */
@Injectable()
export class DeepReportRateClient {
  private readonly logger = new Logger(DeepReportRateClient.name);

  constructor(private readonly limits: DeepAdmissionLimitsService) {}

  async of(provider: string, model: string): Promise<ModelCostRates | null> {
    const { ROUTING_SERVICE_URL, INTER_SERVICE_AUTH_TOKEN } = AppConfig.get();
    const name = `${encodeURIComponent(provider)}/${encodeURIComponent(model)}`;
    let response;
    try {
      response = await httpRequest<unknown>({
        url: `${ROUTING_SERVICE_URL}${DEEP_REPORT_RATE_PATH}/${name}`,
        method: HttpMethod.GET,
        headers: { Authorization: `Service ${INTER_SERVICE_AUTH_TOKEN}` },
        timeoutMs: this.limits.current().allowanceTimeoutMs,
        allowedHosts: declaredHost(ROUTING_SERVICE_URL),
      });
    } catch (error) {
      this.logger.warn(`research.deep report prices unread: ${describeErrorForLog(error)}`);
      throw this.unavailable();
    }
    if (response.status === HttpStatus.NOT_FOUND) {
      return null;
    }
    const answer = deepReportRatesAnswerSchema.safeParse(response.data);
    if (!response.ok || !answer.success) {
      this.logger.warn(`research.deep report prices unreadable status=${String(response.status)}`);
      throw this.unavailable();
    }
    const rates = deepReportRatesSchema.parse(answer.data) as ModelCostRates;
    const own = answer.data.isPriced && answer.data.isFallbackRate !== true;
    return own && rates.inputPerMillionMicroUsd !== null && rates.outputPerMillionMicroUsd !== null
      ? rates
      : null;
  }

  private unavailable(): BusinessException {
    return new BusinessException(
      DEEP_REPORT_FUNDING_MESSAGE_KEY,
      DEEP_REPORT_RATES_UNAVAILABLE_CODE,
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
