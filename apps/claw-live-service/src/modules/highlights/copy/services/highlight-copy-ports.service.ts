import { Inject, Injectable, Optional } from '@nestjs/common';

import { HIGHLIGHT_MODEL_GATEWAY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { ModelGatewayPort } from '../../contracts/ports/highlight-model-gateway.port';

/** The model gateway, optional: without it COPY is not registered and the process still boots. */
@Injectable()
export class HighlightCopyPortsService {
  constructor(
    @Optional()
    @Inject(HIGHLIGHT_MODEL_GATEWAY_PORT)
    private readonly gateway?: ModelGatewayPort,
  ) {}

  hasModels(): boolean {
    return this.gateway !== undefined;
  }

  get models(): ModelGatewayPort {
    if (this.gateway === undefined) {
      throw new Error('HIGHLIGHT_MODEL_GATEWAY_PORT is not provided');
    }
    return this.gateway;
  }
}
