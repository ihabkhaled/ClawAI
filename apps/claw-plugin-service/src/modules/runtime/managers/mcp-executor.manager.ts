import { Injectable, Logger } from '@nestjs/common';

import { CallEffect } from '../../../common/enums/call-effect.enum';
import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { InvokeErrorCode } from '../../../common/enums/invoke-error-code.enum';
import { InvokeOutcome } from '../../../common/enums/invoke-outcome.enum';
import { McpFailureKind } from '../../../common/enums/mcp-failure-kind.enum';
import { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';
import { RuntimeKind } from '../../../common/enums/runtime-kind.enum';
import { TargetKind } from '../../../common/enums/target-kind.enum';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { type McpFailure } from '../../mcp-servers/errors/mcp-failure.error';
import { McpClientManager } from '../../mcp-servers/managers/mcp-client.manager';
import { McpEndpointManager } from '../../mcp-servers/managers/mcp-endpoint.manager';
import { type McpDiscovery, type McpEndpoint } from '../../mcp-servers/types/mcp-client.types';
import { buildCredentialHeaders } from '../../mcp-servers/utilities/credential-header.utility';
import { mcpFailureFromEgress } from '../../mcp-servers/utilities/mcp-failure-from-egress.utility';
import { OAuthTokenManager } from '../../oauth/managers/oauth-token.manager';
import {
  type CatalogTarget,
  type ExecutionContext,
  type ExecutionResult,
  type ServerTarget,
} from '../types/invoke.types';

/**
 * Calls a tool on a remote MCP server: either one of the user's own servers or a curated catalog
 * entry. The credential is opened here for this one request and attached only to that server's URL.
 * Whatever the server answers is untrusted text; whatever goes wrong reads as one of a few generic
 * messages, so the answer never says what is or is not reachable from our network.
 */
@Injectable()
export class McpExecutorManager {
  private readonly logger = new Logger(McpExecutorManager.name);

  constructor(
    private readonly client: McpClientManager,
    private readonly endpoints: McpEndpointManager,
    private readonly crypto: CredentialCryptoManager,
    private readonly oauth: OAuthTokenManager,
  ) {}

  async execute(
    target: CatalogTarget | ServerTarget,
    args: Record<string, unknown>,
    context: ExecutionContext,
  ): Promise<ExecutionResult> {
    const endpoint = await this.endpointFor(target, context.userId);
    if (endpoint === null) {
      return this.fail(
        InvokeOutcome.BLOCKED,
        InvokeErrorCode.CREDENTIAL_UNREADABLE,
        'The credential for this server is missing.',
        false,
        CallEffect.NOT_SENT,
      );
    }
    try {
      const result = await this.client.callTool(endpoint, {
        remoteName:
          target.kind === TargetKind.SERVER
            ? target.remoteName
            : (target.remoteName ?? target.toolName),
        args,
        timeoutMs: context.timeoutMs,
        maxResultBytes: context.maxResultBytes,
        signal: context.signal,
      });
      const note =
        result.droppedBlocks > 0
          ? `\n[${String(result.droppedBlocks)} non-text content block(s) omitted]`
          : '';
      return {
        outcome: result.isError ? InvokeOutcome.ERROR : InvokeOutcome.OK,
        text: `${result.text}${note}`,
        errorCode: result.isError ? InvokeErrorCode.TOOL_FAILED : null,
        serverFault: false,
        truncated: false,
      };
    } catch (error) {
      return this.fromFailure(mcpFailureFromEgress(error), target);
    }
  }

  private fromFailure(failure: McpFailure, target: CatalogTarget | ServerTarget): ExecutionResult {
    this.logger.warn(`fromFailure: ${target.slug} ${failure.kind} ${failure.detail}`);
    const effect = failure.effect ?? undefined;
    switch (failure.kind) {
      case McpFailureKind.TIMEOUT:
        return this.fail(
          InvokeOutcome.TIMEOUT,
          InvokeErrorCode.TIMED_OUT,
          'The server took too long to answer.',
          true,
          effect,
        );
      case McpFailureKind.ABORTED:
        return this.fail(
          InvokeOutcome.ERROR,
          InvokeErrorCode.ABORTED,
          'The call was cancelled.',
          false,
          effect,
        );
      case McpFailureKind.OVERSIZED:
        return this.fail(
          InvokeOutcome.ERROR,
          InvokeErrorCode.RESULT_TOO_LARGE,
          'The server answered with more data than allowed.',
          false,
          effect,
        );
      case McpFailureKind.REJECTED:
        return this.fail(
          InvokeOutcome.ERROR,
          InvokeErrorCode.TOOL_FAILED,
          'The server answered in a way that could not be used.',
          true,
          effect,
        );
      default:
        return this.fail(
          InvokeOutcome.ERROR,
          InvokeErrorCode.TOOL_FAILED,
          'The server could not be reached.',
          true,
          effect,
        );
    }
  }

  private async endpointFor(
    target: CatalogTarget | ServerTarget,
    userId: string,
  ): Promise<McpEndpoint | null> {
    if (target.kind === TargetKind.SERVER) {
      return this.endpoints.forServer({
        id: target.serverId ?? '',
        ownerUserId: target.ownerUserId,
        url: target.url,
        authKind: target.authKind,
      });
    }
    return this.catalogEndpoint({
      userId,
      installId: target.installId,
      manifest: target.manifest,
      credential: target.credential,
    });
  }

  /**
   * The endpoint (address and this user's credential headers) of one catalog install, or null while the
   * user has not signed in. The credential is opened here for one request and never leaves.
   */
  async catalogEndpoint(input: {
    userId: string;
    installId: string | null;
    manifest: CatalogTarget['manifest'];
    credential: CatalogTarget['credential'];
  }): Promise<McpEndpoint | null> {
    const { manifest, userId, installId } = input;
    const runtime = manifest.runtime;
    if (runtime.kind !== RuntimeKind.MCP_REMOTE) return null;
    if (manifest.auth.kind === AuthKind.NONE) {
      return { url: runtime.server.url, headers: {} };
    }
    if (manifest.auth.kind === AuthKind.OAUTH2_PKCE) {
      return this.signedInEndpoint(runtime.server.url, userId, installId);
    }
    const sealed = input.credential;
    const value =
      sealed === null || installId === null
        ? null
        : this.crypto.open(sealed.ciphertext, userId, installId);
    if (sealed === null || value === null) return null;
    return {
      url: runtime.server.url,
      headers: buildCredentialHeaders(sealed.kind, sealed.headerName, value),
    };
  }

  /** One bounded tools/list with this user's own connection. Null while they are not signed in. */
  async discoverFor(
    input: Parameters<McpExecutorManager['catalogEndpoint']>[0],
    signal?: AbortSignal,
  ): Promise<McpDiscovery | null> {
    const endpoint = await this.catalogEndpoint(input);
    return endpoint === null ? null : this.client.discover(endpoint, signal);
  }

  /** Null until the user has signed in to this install, or when the sign-in has died. */
  private async signedInEndpoint(
    url: string,
    userId: string,
    installId: string | null,
  ): Promise<McpEndpoint | null> {
    if (installId === null) return null;
    const token = await this.oauth.accessToken({
      kind: OAuthOwnerKind.INSTALL,
      userId,
      id: installId,
    });
    return token === null
      ? null
      : { url, headers: buildCredentialHeaders(AuthKind.OAUTH2_PKCE, '', token) };
  }

  private fail(
    outcome: InvokeOutcome,
    errorCode: InvokeErrorCode,
    text: string,
    serverFault: boolean,
    effect?: CallEffect,
  ): ExecutionResult {
    return {
      outcome,
      text,
      errorCode,
      serverFault,
      truncated: false,
      ...(effect === undefined ? {} : { effect }),
    };
  }
}
