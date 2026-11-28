import 'reflect-metadata';
import { MODULE_METADATA } from '@nestjs/common/constants';

import { SourcesService } from '../../services/sources.service';
import { SourcesModule } from '../../sources.module';
import { AbuseSignalClient } from '../abuse-signal.client';

/**
 * The specs build services with `new`, so a missing provider or a parameter Nest cannot resolve
 * would only show at boot. This pins both.
 */
describe('AbuseSignalClient wiring (live-service)', () => {
  it('SourcesService takes the client, by class, as its last constructor parameter', () => {
    const types = Reflect.getMetadata('design:paramtypes', SourcesService) as unknown[];
    expect(types.at(-1)).toBe(AbuseSignalClient);
  });

  it('the module that provides SourcesService also provides the client', () => {
    const providers = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, SourcesModule) as unknown[];
    expect(providers).toEqual(expect.arrayContaining([SourcesService, AbuseSignalClient]));
  });
});
