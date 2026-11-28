import 'reflect-metadata';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';

import { WorkspaceConnectorService } from '../../services/workspace-connector.service';
import { WorkspaceModule } from '../../workspace.module';
import { AbuseSignalClient } from '../abuse-signal.client';

/**
 * The specs build services with `new`, so a missing provider or a parameter Nest cannot resolve
 * would only show at boot. This pins both.
 */
describe('AbuseSignalClient wiring (workspace-service)', () => {
  it('WorkspaceConnectorService takes the client, by class, as its last constructor parameter', () => {
    const types = Reflect.getMetadata('design:paramtypes', WorkspaceConnectorService) as unknown[];
    expect(types.at(-1)).toBe(AbuseSignalClient);
  });

  it('the module that provides the service also provides the client', () => {
    const providers = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, WorkspaceModule) as unknown[];
    expect(providers).toEqual(
      expect.arrayContaining([WorkspaceConnectorService, AbuseSignalClient]),
    );
  });
});
