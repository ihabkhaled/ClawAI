import { Logger } from '@nestjs/common';

import { EGRESS_GATE_REPORT_MS } from './modules/sources/constants/egress.constants';
import { EgressRefusal } from './modules/sources/enums/egress-refusal.enum';
import { startEgressGate } from './modules/sources/utilities/egress-gate.utility';

/**
 * Entry point of the `highlight-egress` container (production compose, ADR-237). It reads no
 * configuration and no secret. It logs counts only, never a destination.
 */
async function bootstrap(): Promise<void> {
  const logger = new Logger('HighlightEgress');
  const gate = await startEgressGate();
  let reported = 0;
  setInterval(() => {
    const refused = gate.stats().refused[EgressRefusal.INTERNAL];
    if (refused <= reported) return;
    logger.warn(`refused ${String(refused - reported)} internal destination(s)`);
    reported = refused;
  }, EGRESS_GATE_REPORT_MS);
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void gate.close().then(() => process.exit(0));
    });
  }
  logger.log('the highlight egress proxy is listening');
}

void bootstrap();
