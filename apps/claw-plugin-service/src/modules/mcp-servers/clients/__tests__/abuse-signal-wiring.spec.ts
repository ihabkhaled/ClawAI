import 'reflect-metadata';
import { MODULE_METADATA } from '@nestjs/common/constants';

import { McpServersModule } from '../../mcp-servers.module';
import { McpServerReviewService } from '../../services/mcp-server-review.service';
import { McpServersService } from '../../services/mcp-servers.service';
import { AbuseSignalClient } from '../abuse-signal.client';

/**
 * The specs build services with `new` (and Vitest cannot see a missing provider), so a parameter
 * Nest cannot resolve would only show at boot. This pins both.
 */
describe('AbuseSignalClient wiring (plugin-service)', () => {
  it.each([
    ['McpServersService', McpServersService],
    ['McpServerReviewService', McpServerReviewService],
  ])('%s takes the client, by class, as its last constructor parameter', (_name, target) => {
    const types = Reflect.getMetadata('design:paramtypes', target) as unknown[];
    expect(types.at(-1)).toBe(AbuseSignalClient);
  });

  it('the module that provides both services also provides the client', () => {
    const providers = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, McpServersModule) as unknown[];
    expect(providers).toEqual(
      expect.arrayContaining([McpServersService, McpServerReviewService, AbuseSignalClient]),
    );
  });
});
