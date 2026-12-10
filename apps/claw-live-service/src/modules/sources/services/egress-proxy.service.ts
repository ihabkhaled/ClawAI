import { lookup } from 'node:dns/promises';

import { Inject, Injectable, Logger, type OnModuleDestroy, Optional } from '@nestjs/common';

import { childEnvironment } from '../../../common/utilities/process.utility';
import { EgressProxy } from '../adapters/egress-proxy.adapter';
import {
  EGRESS_BYPASS_VARIABLES,
  EGRESS_CONNECT_TIMEOUT_MS,
  EGRESS_IDLE_TIMEOUT_MS,
  EGRESS_LIVE_PORTS,
  EGRESS_MAX_CONNECTIONS,
  EGRESS_UPSTREAM,
  EGRESS_WEB_PORTS,
} from '../constants/egress.constants';
import { YTDLP_REMOTE_TARGET } from '../constants/ytdlp-runner.constants';
import { EgressRefusal } from '../enums/egress-refusal.enum';
import type { EgressProxySession, EgressRunOptions, EgressTarget } from '../types/egress.types';
import type { YtdlpRemoteTarget } from '../types/ytdlp-runner.types';
import { createEgressAddressRule, localNetworks } from '../utilities/egress-target.utility';
import { SourceUrlGuardService } from './source-url-guard.service';

/**
 * The egress guard of the download tools. Every yt-dlp run gets a proxy URL from here: Live shares
 * one long-lived proxy, a Highlight run opens its own (so its bytes are capped and counted). There
 * is no direct fallback: when the proxy cannot start, or the child environment would let a tool go
 * around it, the tool does not run. In the highlight worker every proxy chains to the
 * `highlight-egress` container (EGRESS_UPSTREAM): that is the boundary a compromised child cannot
 * step around, because the worker's networks have no route out. In the API container yt-dlp runs in
 * the `video-downloader` container (YTDLP_REMOTE_TARGET), so its proxy listens on the network the two
 * share instead of on loopback.
 */
@Injectable()
export class EgressProxyService implements OnModuleDestroy {
  private readonly logger = new Logger(EgressProxyService.name);
  private shared: Promise<EgressProxy> | undefined;
  private reported = 0;

  constructor(
    private readonly guard: SourceUrlGuardService,
    @Optional()
    @Inject(EGRESS_UPSTREAM)
    private readonly upstream?: EgressTarget,
    @Optional()
    @Inject(YTDLP_REMOTE_TARGET)
    private readonly remote?: YtdlpRemoteTarget,
  ) {}

  /** Where yt-dlp runs; undefined means in this container. */
  get ytdlpRemote(): YtdlpRemoteTarget | undefined {
    return this.remote;
  }

  /** The proxy URL of Live's yt-dlp runs. */
  async liveProxyUrl(): Promise<string> {
    this.assertNoBypass();
    this.shared ??= this.start(EGRESS_LIVE_PORTS, { maxDownstreamBytes: null }).catch(
      (error: unknown) => {
        this.shared = undefined;
        throw error;
      },
    );
    const proxy = await this.shared;
    return proxy.url;
  }

  /** A proxy for one run; the caller closes it. */
  async openRun(options: EgressRunOptions): Promise<EgressProxySession> {
    this.assertNoBypass();
    return this.start(EGRESS_WEB_PORTS, options);
  }

  /** Logs (a count only) that the shared proxy refused inside targets since the last call. */
  async reportLiveRefusals(): Promise<void> {
    const proxy = await this.shared?.catch(() => null);
    const refused = proxy?.stats().refused[EgressRefusal.INTERNAL] ?? 0;
    if (refused <= this.reported) return;
    this.logger.warn(
      `egress guard refused ${String(refused - this.reported)} internal destination(s)`,
    );
    this.reported = refused;
  }

  async onModuleDestroy(): Promise<void> {
    const proxy = await this.shared?.catch(() => null);
    this.shared = undefined;
    await proxy?.close();
  }

  /** Names the variable, never its value. */
  private assertNoBypass(): void {
    const set = Object.entries(childEnvironment()).find(
      ([key, value]) => EGRESS_BYPASS_VARIABLES.includes(key) && (value ?? '') !== '',
    );
    if (set === undefined) return;
    this.logger.error(`${set[0]} would let a download tool bypass the egress guard; unset it`);
    throw new Error('EGRESS_BYPASS_ENVIRONMENT');
  }

  private async start(
    allowedPorts: ReadonlySet<number>,
    options: EgressRunOptions,
  ): Promise<EgressProxy> {
    return EgressProxy.start({
      listen: await this.listenAddress(),
      upstream: this.upstream,
      resolve: (host) => this.guard.resolveHost(host),
      // Read per proxy: a container can be attached to a network while it runs.
      isAllowed: createEgressAddressRule(localNetworks()),
      allowedPorts,
      maxDownstreamBytes: options.maxDownstreamBytes,
      onOverflow: options.onOverflow,
      connectTimeoutMs: EGRESS_CONNECT_TIMEOUT_MS,
      idleTimeoutMs: EGRESS_IDLE_TIMEOUT_MS,
      maxConnections: EGRESS_MAX_CONNECTIONS,
    });
  }

  /** This container's address on the downloader's network; undefined keeps the loopback default. */
  private async listenAddress(): Promise<EgressTarget | undefined> {
    if (this.remote === undefined) return undefined;
    const { address } = await lookup(this.remote.proxyHost, { family: 4 });
    return { host: address, port: 0 };
  }
}
