import { type FakeMcpOptions, FakeMcpServer } from './fake-mcp-server';
import { buildFakeNetwork, type FakeNetwork } from './fake-network';
import { type FakeClient, type FakeOAuthOptions, FakeOAuthProvider } from './fake-oauth-provider';

export * from './fake-mcp-server';
export * from './fake-network';
export * from './fake-oauth-provider';

/** Our own redirect address, the one a provider app must register. */
export const PROOF_CALLBACK = 'https://claw.test/api/v1/plugins/oauth/callback';

export type ProofWorld = FakeNetwork & {
  provider: FakeOAuthProvider;
  mcp: FakeMcpServer;
  /** An app an admin set up at the provider by hand, with our callback registered. */
  app: FakeClient;
};

/**
 * One provider and one hosted MCP server that trusts it, mounted on a guarded fake network. The MCP
 * server asks for a bearer token the provider issued, and answers 401 with the metadata pointer
 * when it has none, which is the shape of every hosted platform server.
 */
export function buildProofWorld(
  input: {
    oauth?: FakeOAuthOptions;
    mcp?: Omit<FakeMcpOptions, 'auth' | 'authorizationServer'>;
    listWithoutToken?: boolean;
  } = {},
): ProofWorld {
  const network = buildFakeNetwork();
  const provider = new FakeOAuthProvider(input.oauth);
  const mcp = new FakeMcpServer({
    ...input.mcp,
    authorizationServer: provider.issuer,
    auth: {
      accountOf: (token) => provider.accountOf(token),
      listWithoutToken: input.listWithoutToken ?? true,
    },
  });
  network.transport.mount(provider.host, provider.handler);
  network.transport.mount(mcp.host, mcp.handler);
  const app = provider.provisionClient({ redirectUris: [PROOF_CALLBACK] });
  return { ...network, provider, mcp, app };
}
