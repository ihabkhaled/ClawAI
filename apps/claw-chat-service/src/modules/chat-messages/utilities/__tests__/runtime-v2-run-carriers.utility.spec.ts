import {
  readRunCarriers,
  withRunReadOnly,
  workspaceContextPart,
} from '../runtime-v2-run-carriers.utility';

describe('readRunCarriers', () => {
  it('reads nothing special from an ordinary run', () => {
    expect(readRunCarriers({ metadata: { runtimeV2: {} } })).toEqual({ readOnly: false });
    expect(readRunCarriers({ metadata: { readOnly: false } })).toEqual({ readOnly: false });
  });

  it('reads a known effort profile and ignores anything else', () => {
    expect(readRunCarriers({ metadata: { effortProfile: 'HIGH' } })).toEqual({
      readOnly: false,
      effortProfile: 'HIGH',
    });
    expect(readRunCarriers({ metadata: { effortProfile: 'turbo' } })).toEqual({ readOnly: false });
  });

  it('reads the context only as text, and any odd readOnly value as read-only', () => {
    expect(readRunCarriers({ metadata: { readOnly: true, workspaceContext: 'file' } })).toEqual({
      readOnly: true,
      workspaceContext: 'file',
    });
    expect(readRunCarriers({ metadata: { readOnly: 'true', workspaceContext: 5 } })).toEqual({
      readOnly: true,
    });
    expect(readRunCarriers({ metadata: { workspaceContext: '' } })).toEqual({ readOnly: false });
  });

  it.each([null, [], 'text', 5])('fails closed when the metadata is %j', (metadata) => {
    expect(readRunCarriers({ metadata })).toEqual({ readOnly: true });
  });

  it('fails closed when the message cannot be found', () => {
    expect(readRunCarriers(null)).toEqual({ readOnly: true });
    expect(readRunCarriers(undefined)).toEqual({ readOnly: true });
  });
});

describe('what the loop does with the carriers', () => {
  it('adds no key and returns the same object for an ordinary run', () => {
    const context = { systemPrompt: 'base' };
    expect(withRunReadOnly(context, { readOnly: false })).toBe(context);
    expect(workspaceContextPart({ readOnly: false })).toEqual({});
  });

  it('marks the context read-only and passes the context text on', () => {
    expect(withRunReadOnly({ systemPrompt: 'base' }, { readOnly: true })).toEqual({
      systemPrompt: 'base',
      runReadOnly: true,
    });
    expect(workspaceContextPart({ readOnly: false, workspaceContext: 'x' })).toEqual({
      workspaceContext: 'x',
    });
  });
});
