import { type McpFailureKind } from '../../../common/enums/mcp-failure-kind.enum';

/**
 * A call to a remote MCP server did not succeed. `detail` is for the audit log, never for a user.
 * `blockedInternal` is true only when the egress guard refused because the host points inside our
 * network (ADR-233): the one failure a caller may report for a URL the user supplied.
 */
export class McpFailure extends Error {
  constructor(
    readonly kind: McpFailureKind,
    readonly detail: string = '',
    readonly blockedInternal: boolean = false,
  ) {
    super(kind);
    this.name = 'McpFailure';
  }
}
