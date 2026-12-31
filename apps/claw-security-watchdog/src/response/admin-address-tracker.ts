import { access, constants } from 'node:fs/promises';

import { canonicalHostAddress, parseAddress } from '../ip-intel/ip-address';
import { logger } from '../shared/logger';
import { setBounded } from '../watchers/bounded-map';
import { detectAttackSignatures } from '../watchers/log/detectors/attack-signature.detector';
import { createFileFollower } from '../watchers/log/follow-file';
import { parseOsAuthLine } from '../watchers/log/parsers/auth-log.parser';
import { parseNginxAccessLine } from '../watchers/log/parsers/nginx-access-log.parser';
import { tailFile, type TailHandle } from '../watchers/log/tail-file';
import { isAdminSuccess } from '../watchers/request-path';
import {
  ADMIN_API_PREFIXES,
  ADMIN_PROTECTION_MS,
  MAX_TRACKED_ADDRESSES,
} from './response.constants';
import type { AdminAddressStore } from './response.types';

/** One address is written at most this often. */
const REWRITE_AFTER_MS = 10 * 60_000;
/** How often to look again for an access log that was not there at start. */
const CATCH_UP_RETRY_MS = 5_000;

export interface AdminAddressTrackerOptions {
  accessLogPaths: readonly string[];
  authLogPaths: readonly string[];
  store: AdminAddressStore;
  now?: () => number;
  retryMs?: number;
}

async function isReadable(filePath: string): Promise<boolean> {
  try {
    await access(filePath, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Learns which addresses an administrator really uses: a successful admin API request in the access
 * log, or an accepted ssh login. It reads the whole current log (and the last rotated one) at start,
 * so the protection holds from the first minute. Until that is done nothing may be blocked.
 */
export class AdminAddressTracker {
  private readonly written = new Map<string, number>();
  private readonly handles: TailHandle[] = [];
  private pending: Promise<void> = Promise.resolve();
  private caughtUp = false;
  private retryTimer: ReturnType<typeof setInterval> | null = null;
  private failedWrites = 0;

  constructor(private readonly options: AdminAddressTrackerOptions) {}

  /** False until the access log was read through, and while an admin address could not be saved. */
  isReady(): boolean {
    return this.caughtUp && this.failedWrites === 0;
  }

  async start(): Promise<void> {
    const readable: string[] = [];
    for (const filePath of this.options.accessLogPaths) {
      if (await isReadable(filePath)) readable.push(filePath);
    }
    for (const filePath of this.options.accessLogPaths) {
      await this.readOnce(`${filePath}.1`);
      this.handles.push(
        await tailFile({ filePath, fromEnd: false, onLine: (line) => this.observeAccess(line) }),
      );
    }
    for (const filePath of this.options.authLogPaths) {
      this.handles.push(
        await tailFile({ filePath, fromEnd: false, onLine: (line) => this.observeAuth(line) }),
      );
    }
    await this.pending;
    this.caughtUp = readable.length > 0;
    if (!this.caughtUp) {
      logger.warn('auto-block: no readable access log yet, so no address will be blocked');
      this.waitForAccessLog();
    }
  }

  stop(): void {
    for (const handle of this.handles) handle.stop();
    this.handles.length = 0;
    this.stopWaiting();
    this.caughtUp = false;
  }

  /** Resolves once every address seen so far has been saved. */
  settled(): Promise<void> {
    return this.pending;
  }

  observeAccess(text: string): void {
    // Cheap first look: almost no line is an admin request.
    if (!text.includes('/api/v1/admin')) return;
    const line = parseNginxAccessLine(text);
    if (line === null || !isAdminSuccess(line, ADMIN_API_PREFIXES)) return;
    // An attack that got a 200 under /api/v1/admin must not make the attacker untouchable.
    if (detectAttackSignatures(line) !== null) return;
    this.remember(line.remoteAddr, line.time?.getTime() ?? this.now());
  }

  observeAuth(text: string): void {
    if (!text.includes('Accepted ')) return;
    const line = parseOsAuthLine(text);
    if (line?.event !== 'auth-success' || line.sourceIp === null) return;
    this.remember(line.sourceIp, line.time?.getTime() ?? this.now());
  }

  /** The log can appear after this service did (a fresh server, a slow log writer). */
  private waitForAccessLog(): void {
    let reading = false;
    this.retryTimer = setInterval(() => {
      if (reading) return;
      reading = true;
      void this.catchUp()
        .catch((error: unknown) => {
          logger.warn({ error: String(error) }, 'auto-block: the access log could not be read');
        })
        .finally(() => {
          reading = false;
        });
    }, this.options.retryMs ?? CATCH_UP_RETRY_MS);
    this.retryTimer.unref();
  }

  private stopWaiting(): void {
    if (this.retryTimer !== null) clearInterval(this.retryTimer);
    this.retryTimer = null;
  }

  /** Reads what is in the log now, from its first line, before saying the admins are known. */
  private async catchUp(): Promise<void> {
    let found = false;
    for (const filePath of this.options.accessLogPaths) {
      if (!(await isReadable(filePath))) continue;
      await this.readOnce(filePath);
      found = true;
    }
    await this.pending;
    if (!found || this.retryTimer === null) return;
    this.stopWaiting();
    this.caughtUp = true;
    logger.info('auto-block: the access log is readable now');
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  private async readOnce(filePath: string): Promise<void> {
    if (!(await isReadable(filePath))) return;
    const follower = createFileFollower(filePath, false);
    let more = true;
    while (more) more = await follower.read({ onLine: (line) => this.observeAccess(line) });
    await follower.close();
  }

  private remember(rawAddress: string, atMs: number): void {
    if (parseAddress(rawAddress) === null || this.now() - atMs > ADMIN_PROTECTION_MS) return;
    const address = canonicalHostAddress(rawAddress);
    const last = this.written.get(address);
    if (last !== undefined && atMs - last < REWRITE_AFTER_MS) return;
    setBounded(this.written, address, atMs, MAX_TRACKED_ADDRESSES);
    this.pending = this.pending.then(() => this.save(address, atMs));
  }

  private async save(address: string, atMs: number): Promise<void> {
    try {
      await this.options.store.record(address, new Date(atMs));
      this.failedWrites = 0;
    } catch (error) {
      // Not remembered: the next line from this address tries again.
      this.written.delete(address);
      this.failedWrites += 1;
      logger.warn({ error: String(error) }, 'auto-block: an admin address could not be saved');
    }
  }
}
