import { logger } from '../../shared/logger.js';
import type { McpActivityEvent } from './types.js';

/**
 * The data source this watcher runs against. Kept as a tiny interface so production code can be
 * backed by whatever transport eventually carries MCP activity out of plugin-service, and tests
 * can hand it a fixed array with no network, no RabbitMQ, no database.
 */
export interface McpActivitySource {
  /** Returns every `McpActivityEvent` recorded since the last call. Must never throw. */
  pull(): Promise<McpActivityEvent[]>;
}

/**
 * IMPORTANT - read before wiring this into anything real.
 *
 * As of this change, MCP itself is a real, substantial feature of this product
 * (`apps/claw-plugin-service/src/modules/mcp-servers` and `modules/runtime`: users register their
 * own remote MCP servers behind an SSRF-guarded egress manager, curated MCP_REMOTE catalog entries
 * exist, and `POST /plugins/invoke` runs tool calls with consent, risk levels and an audit table,
 * `plugin_invocations`). What does NOT exist yet is any pipe that carries that activity to this
 * (separate) security-watchdog service:
 *
 *   - `docs/implementation/plugins-and-mcp-design.md` names the intended RabbitMQ events
 *     (`plugin.invoked`, `plugin.server.registered`, `plugin.server.needs_review`, ...) on the
 *     `claw.events` exchange, consumed by `audit-service`.
 *   - `apps/claw-plugin-service/CLAUDE.md` lists them under "Not built yet": "events (`plugin.invoked`
 *     and friends)" have never been published. `docs/02-business-product/plugins-roadmap/GAPS.md`
 *     item P1-4 says the same.
 *   - Nothing publishes connection-attempt telemetry at all; the closest thing is
 *     `mcp-servers/clients/abuse-signal.client.ts`, which reports only one narrow case (a user's own
 *     server URL refused for pointing at an internal host) directly to auth-service, not as a
 *     general event stream, and not to this service.
 *
 * So this source is a documented no-op: it proves the watcher's wiring (`start`/`stop`, polling,
 * detectors, `emitWatchdogEvent`) end-to-end without inventing a fake integration point. Once
 * plugin-service (or audit-service, replaying `claw.events`) exposes real MCP activity - either by
 * shipping the planned events above, or an internal read endpoint - replace this with an adapter
 * that maps that feed onto `McpActivityEvent` (see `types.ts` for the exact shape expected) and pass
 * it to `start({ source })`.
 */
export class NotWiredMcpActivitySource implements McpActivitySource {
  private warned = false;

  async pull(): Promise<McpActivityEvent[]> {
    if (!this.warned) {
      this.warned = true;
      logger.warn(
        { watcher: 'mcp' },
        'no MCP activity feed is wired up yet; running against an empty source - see ' +
          'source.ts NotWiredMcpActivitySource for what is missing and the contract a real ' +
          'adapter must satisfy',
      );
    }
    return [];
  }
}
