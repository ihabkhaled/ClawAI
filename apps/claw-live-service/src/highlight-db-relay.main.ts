import { Logger } from '@nestjs/common';

import { HighlightDbRelay } from './modules/highlights/worker/adapters/highlight-db-relay.adapter';
import {
  HIGHLIGHT_DB_RELAY_LISTEN_HOST,
  HIGHLIGHT_DB_RELAY_LISTEN_PORT,
  HIGHLIGHT_DB_RELAY_TARGET_HOST,
  HIGHLIGHT_DB_RELAY_TARGET_PORT,
} from './modules/highlights/worker/constants/highlight-db-relay.constants';

/**
 * Entry point of the `highlight-db-relay` container (production compose, ADR-237). It reads no
 * configuration and no secret.
 */
async function bootstrap(): Promise<void> {
  const relay = await HighlightDbRelay.start({
    listen: { host: HIGHLIGHT_DB_RELAY_LISTEN_HOST, port: HIGHLIGHT_DB_RELAY_LISTEN_PORT },
    target: { host: HIGHLIGHT_DB_RELAY_TARGET_HOST, port: HIGHLIGHT_DB_RELAY_TARGET_PORT },
  });
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void relay.close().then(() => process.exit(0));
    });
  }
  new Logger('HighlightDbRelay').log('the highlight database relay is listening');
}

void bootstrap();
