import { describe, expect, it } from 'vitest';
import { RuntimeProtocolService } from '../runtime-protocol.service';

describe('RuntimeProtocolService', () => {
  it('advertises the wired Runtime V2 tool-execution contract', () => {
    const service = new RuntimeProtocolService();

    expect(service.getDescriptor()).toEqual({
      versions: ['2.0', '1.0'],
      preferred: '2.0',
      transports: ['sse'],
      features: {
        capabilityManifest: true,
        orderedRunEvents: true,
        toolExecution: true,
      },
      startFields: {
        workspaceContext: true,
        research: true,
        routingMode: true,
        clientIntent: true,
        readOnly: true,
      },
      limits: {
        maxEventBytes: 1_048_576,
        maxActiveRuns: 8,
      },
    });
    expect(Object.isFrozen(service.getDescriptor())).toBe(true);
    expect(Object.isFrozen(service.getDescriptor().features)).toBe(true);
    expect(Object.isFrozen(service.getDescriptor().startFields)).toBe(true);
  });

  it('keeps the features object unchanged for strict old parsers', () => {
    const descriptor = new RuntimeProtocolService().getDescriptor();

    expect(Object.keys(descriptor.features).sort()).toEqual([
      'capabilityManifest',
      'orderedRunEvents',
      'toolExecution',
    ]);
    expect(Object.keys(descriptor).sort()).toEqual([
      'features',
      'limits',
      'preferred',
      'startFields',
      'transports',
      'versions',
    ]);
  });

  it('returns the same side-effect-free descriptor instance', () => {
    const service = new RuntimeProtocolService();

    expect(service.getDescriptor()).toBe(service.getDescriptor());
  });
});
