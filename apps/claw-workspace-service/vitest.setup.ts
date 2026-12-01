import { resolveApprovedAddresses } from '@claw/shared-utilities';

import { outboundResolution } from './src/common/utilities/outbound-resolution.utility';
import { outboundTransport } from './src/common/utilities/outbound-transport.utility';

// Stream 12.2 / 13.3 / 11.4 close-out — seed the env BEFORE any module that
// invokes AppConfig.get() at module-load time (the @Cron decorators in
// AutoSuggestSchedulerManager evaluate at class-load time, which happens as
// the spec file imports it). Loaded from vitest.config.ts setupFiles.
process.env['WORKSPACE_DATABASE_URL'] = 'postgres://localhost/test';
process.env['REDIS_URL'] = 'redis://localhost:6379';
process.env['RABBITMQ_URL'] = 'amqp://localhost:5672';
process.env['JWT_SECRET'] = 'a'.repeat(32);
process.env['ENCRYPTION_KEY'] = 'a'.repeat(64);

// Unit tests never touch real DNS: every pinned destination resolves to one documented
// public address unless a spec installs its own resolver.
outboundResolution.resolve = (): Promise<readonly string[]> => Promise.resolve(['93.184.216.34']);

// Unit tests never open a socket to it either: the pinned client keeps the REAL address
// judgement and then hands the request to the (mocked) global fetch.
// `guarded-fetch-pinned.utility.spec.ts` puts the real client back.
outboundTransport.pinned = async (url, init, options): Promise<Response> => {
  await resolveApprovedAddresses(url.hostname, {
    allowPrivate: options.allowPrivate === true,
    resolve: options.resolve,
  });
  return fetch(url.href, init);
};
