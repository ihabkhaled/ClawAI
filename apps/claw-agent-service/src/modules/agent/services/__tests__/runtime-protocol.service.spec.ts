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
      limits: {
        maxEventBytes: 1_048_576,
        maxActiveRuns: 8,
      },
    });
    expect(Object.isFrozen(service.getDescriptor())).toBe(true);
    expect(Object.isFrozen(service.getDescriptor().features)).toBe(true);
  });

  it('adds the start fields only for a client that asks for them', () => {
    const service = new RuntimeProtocolService();

    expect(service.getDescriptor('start-fields')).toEqual({
      ...service.getDescriptor(),
      startFields: {
        outsideReading: true,
        workspaceContext: true,
        research: true,
        routingMode: true,
        clientIntent: true,
        readOnly: true,
        emptyReadOnlyCatalog: true,
        longPrompt: true,
        chatTurn: true,
        approvalCards: true,
      },
    });
  });

  // Every extension up to 1.151 rejects the whole answer on one unknown key and then uses the old engine.
  it.each([undefined, '', 'other', ['start-fields'], { a: 'start-fields' }])(
    'sends only the original keys when the client asks for %j',
    (include) => {
      const descriptor = new RuntimeProtocolService().getDescriptor(include);

      expect(Object.keys(descriptor.features).sort()).toEqual([
        'capabilityManifest',
        'orderedRunEvents',
        'toolExecution',
      ]);
      expect(Object.keys(descriptor).sort()).toEqual([
        'features',
        'limits',
        'preferred',
        'transports',
        'versions',
      ]);
    },
  );

  it('returns the same side-effect-free descriptor instance', () => {
    const service = new RuntimeProtocolService();

    expect(service.getDescriptor()).toBe(service.getDescriptor());
  });
});
