import 'reflect-metadata';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';

import { AppModule } from '../../../app/app.module';
import { RuntimeCrawlManager } from '../../../modules/runtime-crawl/managers/runtime-crawl.manager';
import { AbuseSignalModule } from '../abuse-signal.module';
import { AbuseSignalReporter } from '../abuse-signal-reporter.service';

// AppModule reads its configuration while it is imported; this spec only needs its metadata.
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      AUTH_SERVICE_URL: 'http://auth:4001',
      INTER_SERVICE_AUTH_TOKEN: 'x'.repeat(40),
    }),
  },
}));

/**
 * Vitest cannot see a missing provider (it builds services with `new`), and a constructor
 * parameter typed as an interface or a `Pick<>` is emitted as `Object`, which Nest cannot resolve
 * at boot. These pin that the reporter is a constructor parameter resolved by its class, and that
 * the global module is in the app: the two ways the wiring fails silently.
 */
describe('AbuseSignalReporter wiring', () => {
  it('RuntimeCrawlManager takes the reporter, by class, as its last constructor parameter', () => {
    const types = Reflect.getMetadata('design:paramtypes', RuntimeCrawlManager) as unknown[];
    expect(types.at(-1)).toBe(AbuseSignalReporter);
  });

  it('the app imports the global module that provides and exports the reporter', () => {
    const imports = Reflect.getMetadata(MODULE_METADATA.IMPORTS, AppModule) as unknown[];
    expect(imports).toContain(AbuseSignalModule);
    expect(Reflect.getMetadata(MODULE_METADATA.PROVIDERS, AbuseSignalModule)).toContain(
      AbuseSignalReporter,
    );
    expect(Reflect.getMetadata(MODULE_METADATA.EXPORTS, AbuseSignalModule)).toContain(
      AbuseSignalReporter,
    );
    expect(Reflect.getMetadata('__module:global__', AbuseSignalModule)).toBe(true);
  });
});
