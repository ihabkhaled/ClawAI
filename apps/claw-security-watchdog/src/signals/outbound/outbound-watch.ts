/**
 * Fed by the network watcher with the connections it already judged unexpected (ADR-283). A
 * destination a container never reached before, seen shortly after an attack request got through to a
 * service, is what a successful exploit looks like from outside the process.
 */
import { randomUUID } from 'node:crypto';
import type { WatchdogEvent } from '../../shared/event-bus';
import { logger } from '../../shared/logger';
import { isPrivateNetworkAddress } from '../../watchers/network/net-utils';
import type { OutboundConnection } from '../../watchers/network/types';
import { SIGNAL_KINDS } from '../signals.constants';
import { MongoOutboundStore, type OutboundStore } from './outbound-store';
import { sharedRecentAttacks, type RecentAttacks } from './recent-attacks';

export const ATTACK_TO_EGRESS_WINDOW_MS = 10 * 60_000;
export const OUTBOUND_SOURCE = 'claw-security-watchdog/watchers/network/outbound-after-attack';

export class OutboundWatch {
  constructor(
    private readonly store: OutboundStore = new MongoOutboundStore(),
    private readonly attacks: RecentAttacks = sharedRecentAttacks,
  ) {}

  /** Never throws: the network check must finish whether or not this can be stored. */
  async observe(
    connections: readonly OutboundConnection[],
    nowMs: number,
    publish: (event: WatchdogEvent) => void,
  ): Promise<void> {
    try {
      const learned = await this.store.isLearned();
      for (const connection of connections) {
        if (isPrivateNetworkAddress(connection.remoteAddress)) continue;
        await this.judge(connection, learned, nowMs, publish);
      }
      if (!learned) await this.store.markLearned(new Date(nowMs));
    } catch (error) {
      logger.warn(
        { error: error instanceof Error ? error.message : String(error) },
        'outbound-after-attack check failed',
      );
    }
  }

  private async judge(
    connection: OutboundConnection,
    learned: boolean,
    nowMs: number,
    publish: (event: WatchdogEvent) => void,
  ): Promise<void> {
    const { containerName, remoteAddress, remotePort } = connection;
    const id = `${containerName}|${remoteAddress}`;
    if (await this.store.has(id)) return;
    const attack = learned ? this.attacks.latestWithin(nowMs, ATTACK_TO_EGRESS_WINDOW_MS) : null;
    await this.store.add({
      _id: id,
      containerName,
      remoteAddress,
      remotePort,
      firstSeenAt: new Date(nowMs),
      afterAttack: attack,
    });
    if (attack === null) return;
    publish({
      id: randomUUID(),
      domain: 'network',
      severity: 'confirmed-threat',
      source: OUTBOUND_SOURCE,
      detectedAt: new Date(nowMs).toISOString(),
      summary: `${containerName} contacted a new host ${remoteAddress}:${remotePort} shortly after an attack request`,
      rawEvidence: {
        kind: SIGNAL_KINDS.EGRESS_AFTER_ATTACK,
        containerName,
        remoteAddress,
        remotePort,
        attackAddress: attack.address,
        attackRequest: `${attack.method} ${attack.path}`,
        secondsAfterAttack: Math.round((nowMs - attack.atMs) / 1000),
      },
    });
  }
}

export const sharedOutboundWatch = new OutboundWatch();
