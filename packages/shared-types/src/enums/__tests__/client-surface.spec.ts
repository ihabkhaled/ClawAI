import { describe, expect, it } from 'vitest';

import { ClientSurface, knownClientSurface, resolveClientSurface } from '../client-surface.enum';

describe('ClientSurface', () => {
  it('names exactly the four surfaces', () => {
    expect(Object.values(ClientSurface)).toEqual(['WEB', 'VSCODE', 'CLI', 'UNKNOWN']);
  });

  it.each(['WEB', 'VSCODE', 'CLI', 'UNKNOWN'])('reads %s back as itself', (value) => {
    expect(resolveClientSurface(value)).toBe(value);
  });

  it.each([undefined, null, '', 'web', 'JETBRAINS', 7, {}])(
    'reads a missing or unrecognised value (%s) as UNKNOWN, never WEB',
    (value) => {
      expect(resolveClientSurface(value)).toBe(ClientSurface.UNKNOWN);
    },
  );

  it('stores nothing for UNKNOWN, so an unknown client stays null in a ledger', () => {
    expect(knownClientSurface(ClientSurface.UNKNOWN)).toBeUndefined();
    expect(knownClientSurface(undefined)).toBeUndefined();
    expect(knownClientSurface(ClientSurface.CLI)).toBe(ClientSurface.CLI);
  });
});
