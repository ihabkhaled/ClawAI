import { ConnectorGrantRevokerManager } from '../connector-grant-revoker.manager';

const tokenSet = { accessToken: 'access-value', refreshToken: 'refresh-value', scopes: [] };

function build(adapter: { revokeToken?: ReturnType<typeof vi.fn> }) {
  const adapters = { getAdapter: vi.fn().mockReturnValue(adapter) };
  const tokens = { decryptTokenSet: vi.fn().mockReturnValue(tokenSet) };
  return {
    adapters,
    tokens,
    manager: new ConnectorGrantRevokerManager(adapters as never, tokens as never),
  };
}

describe('ConnectorGrantRevokerManager', () => {
  it('revokes the decrypted token set through the provider adapter', async () => {
    const revokeToken = vi.fn().mockResolvedValue(true);
    const { manager, adapters, tokens } = build({ revokeToken });

    const result = await manager.revoke({ id: 'c1', provider: 'GMAIL', encryptedTokens: 'enc' });

    expect(result).toBe(true);
    expect(adapters.getAdapter).toHaveBeenCalledWith('GMAIL');
    expect(tokens.decryptTokenSet).toHaveBeenCalledWith('enc');
    expect(revokeToken).toHaveBeenCalledWith(tokenSet);
  });

  it('does nothing for a connector with no stored tokens', async () => {
    const revokeToken = vi.fn();
    const { manager } = build({ revokeToken });

    await expect(
      manager.revoke({ id: 'c1', provider: 'GMAIL', encryptedTokens: null }),
    ).resolves.toBe(false);
    expect(revokeToken).not.toHaveBeenCalled();
  });

  it('skips a provider that has no revocation endpoint', async () => {
    const { manager } = build({});

    await expect(
      manager.revoke({ id: 'c1', provider: 'MICROSOFT_ONEDRIVE', encryptedTokens: 'enc' }),
    ).resolves.toBe(false);
  });

  it('never throws and never reports success when the provider call fails', async () => {
    const { manager } = build({ revokeToken: vi.fn().mockRejectedValue(new Error('offline')) });

    await expect(
      manager.revoke({ id: 'c1', provider: 'GMAIL', encryptedTokens: 'enc' }),
    ).resolves.toBe(false);
  });

  it('never throws when the stored tokens cannot be decrypted', async () => {
    const { manager, tokens } = build({ revokeToken: vi.fn() });
    tokens.decryptTokenSet.mockImplementation(() => {
      throw new Error('bad ciphertext');
    });

    await expect(
      manager.revoke({ id: 'c1', provider: 'GMAIL', encryptedTokens: 'enc' }),
    ).resolves.toBe(false);
  });

  it('reports false when the provider does not confirm', async () => {
    const { manager } = build({ revokeToken: vi.fn().mockResolvedValue(false) });

    await expect(
      manager.revoke({ id: 'c1', provider: 'SLACK', encryptedTokens: 'enc' }),
    ).resolves.toBe(false);
  });
});
