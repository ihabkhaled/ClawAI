import { type CallEffect } from '../../../common/enums/call-effect.enum';
import { type McpFailureKind } from '../../../common/enums/mcp-failure-kind.enum';

/**
 * A call to a remote MCP server did not succeed. `detail` is for the audit log, never for a user.
 * `blockedInternal` is true only when the egress guard refused because the host points inside our
 * network (ADR-233): the one failure a caller may report for a URL the user supplied.
 * `effect` says what a failed tools/call may have done: NOT_SENT (it surely failed before the request left),
 * UNKNOWN (it may have been delivered and acted on), null (the server answered, or it is not a tool call).
 */
export class McpFailure extends Error {
  constructor(
    readonly kind: McpFailureKind,
    readonly detail: string = '',
    readonly blockedInternal: boolean = false,
    readonly effect: CallEffect | null = null,
  ) {
    super(kind);
    this.name = 'McpFailure';
  }
}
