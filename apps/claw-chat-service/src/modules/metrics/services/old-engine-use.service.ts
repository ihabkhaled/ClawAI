import { Injectable, Logger } from '@nestjs/common';
import { ClientSurface } from '@claw/shared-types';

import { OldEngineEvent } from '../../../common/enums/old-engine-event.enum';
import {
  currentClientKind,
  currentClientVersion,
} from '../../chat-messages/utilities/client-surface.utility';
import { isCodingAgentOrigin } from '../../chat-threads/utilities/thread-origin.utility';
import {
  OLD_ENGINE_AGENT_SURFACES,
  OLD_ENGINE_MAX_VERSIONS,
  OLD_ENGINE_METRICS,
  OLD_ENGINE_VERSION_OTHER,
  OLD_ENGINE_VERSION_PATTERN,
  OLD_ENGINE_VERSION_UNREPORTED,
} from '../constants/old-engine-use.constants';
import { ChatMediaMetricsService } from './chat-media-metrics.service';
import type { ThreadOrigin } from '../../../generated/prisma';

/**
 * Shows in production whether any coding-agent client still uses the old chat
 * engine, so it can be removed once these stay at zero (`GET /metrics`, and one
 * log line per use). Labels are the app and its version, never anything about a
 * user. The web app uses the same endpoints and is not counted.
 */
@Injectable()
export class OldEngineUseService {
  private readonly logger = new Logger(OldEngineUseService.name);
  private readonly counts = new Map<string, number>();
  private readonly versions = new Set<string>([OLD_ENGINE_VERSION_UNREPORTED]);

  constructor(metrics: ChatMediaMetricsService) {
    // Zero from the start: "no use" must be a series that reads 0, not a missing one.
    for (const event of Object.values(OldEngineEvent)) {
      for (const surface of OLD_ENGINE_AGENT_SURFACES) {
        this.counts.set(this.key(event, surface, OLD_ENGINE_VERSION_UNREPORTED), 0);
      }
    }
    metrics.registerSection(() => this.render());
  }

  /** Counts the request when the app, or the thread it writes to, is the coding agent's. */
  record(event: OldEngineEvent, threadOrigin: ThreadOrigin): void {
    const surface = currentClientKind() ?? ClientSurface.UNKNOWN;
    if (!OLD_ENGINE_AGENT_SURFACES.includes(surface) && !isCodingAgentOrigin(threadOrigin)) {
      return;
    }
    const version = this.boundedVersion(currentClientVersion());
    const key = this.key(event, surface, version);
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    this.logger.log(`old-engine-use event=${event} surface=${surface} client_version=${version}`);
  }

  render(): string {
    const lines = OLD_ENGINE_METRICS.flatMap(({ event, name, help }) => [
      `# HELP ${name} ${help}`,
      `# TYPE ${name} counter`,
      ...[...this.counts.entries()]
        .filter(([key]) => key.startsWith(this.prefix(event)))
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, value]) => `${key} ${String(value)}`),
    ]);
    return `${lines.join('\n')}\n`;
  }

  private prefix(event: OldEngineEvent): string {
    return `${OLD_ENGINE_METRICS.find((metric) => metric.event === event)?.name ?? event}{`;
  }

  private key(event: OldEngineEvent, surface: ClientSurface, version: string): string {
    return `${this.prefix(event)}surface="${surface}",client_version="${version}"}`;
  }

  private boundedVersion(value: string | undefined): string {
    if (value === undefined) return OLD_ENGINE_VERSION_UNREPORTED;
    if (!OLD_ENGINE_VERSION_PATTERN.test(value)) return OLD_ENGINE_VERSION_OTHER;
    if (!this.versions.has(value) && this.versions.size >= OLD_ENGINE_MAX_VERSIONS) {
      return OLD_ENGINE_VERSION_OTHER;
    }
    this.versions.add(value);
    return value;
  }
}
