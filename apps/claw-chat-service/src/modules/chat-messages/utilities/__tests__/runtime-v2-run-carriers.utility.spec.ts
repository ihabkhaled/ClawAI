import {
  readRunCarriers,
  withRunReadOnly,
  workspaceContextPart,
} from '../runtime-v2-run-carriers.utility';

describe('readRunCarriers', () => {
  it('reads nothing special from an ordinary run', () => {
    expect(readRunCarriers({ metadata: { runtimeV2: {} } })).toEqual({ readOnly: false });
    expect(readRunCarriers({ metadata: null })).toEqual({ readOnly: false });
  });

  it('reads readOnly and the context only when they are exactly what the start stores', () => {
    expect(readRunCarriers({ metadata: { readOnly: true, workspaceContext: 'file' } })).toEqual({
      readOnly: true,
      workspaceContext: 'file',
    });
    expect(readRunCarriers({ metadata: { readOnly: 'true', workspaceContext: 5 } })).toEqual({
      readOnly: false,
    });
    expect(readRunCarriers({ metadata: { workspaceContext: '' } })).toEqual({ readOnly: false });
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
