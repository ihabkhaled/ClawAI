import { getWatchdogFindingsCollection } from '../../shared/mongo-client.js';

import type { VulnBaselineRepository, VulnFinding } from './types.js';

/** Tags this watcher's own documents in the shared `watchdog_findings` collection. */
const WATCHER_NAME = 'cert-vuln';
const FINDING_KIND = 'vuln-baseline-entry';

/**
 * The one document shape this watcher writes into the shared
 * `watchdog_findings` collection (`src/shared/mongo-client.ts`). There is no
 * dedicated baseline collection in this service's shared skeleton — findings
 * already-seen are themselves the baseline, scoped by `watcher`/`kind` so
 * this watcher never reads or collides with another watcher's documents in
 * the same collection.
 */
interface VulnBaselineFindingDocument {
  watcher: typeof WATCHER_NAME;
  kind: typeof FINDING_KIND;
  key: string;
  advisoryId: string;
  packageName: string;
  severity: 'critical' | 'high';
  service: string;
  firstSeenAt: string;
}

/** Process-lifetime baseline store, for tests and local/manual runs. */
export class InMemoryVulnBaselineRepository implements VulnBaselineRepository {
  private readonly known = new Set<string>();

  async loadKnownKeys(): Promise<ReadonlySet<string>> {
    return new Set(this.known);
  }

  async recordNewFindings(findings: readonly VulnFinding[]): Promise<void> {
    for (const finding of findings) this.known.add(finding.key);
  }
}

/**
 * Mongo-backed `VulnBaselineRepository` over the shared `watchdog_findings`
 * collection, read and written only through `src/shared/mongo-client.ts` per
 * this service's rule that no watcher opens its own Mongo connection.
 */
export class MongoVulnBaselineRepository implements VulnBaselineRepository {
  async loadKnownKeys(): Promise<ReadonlySet<string>> {
    const collection = await getWatchdogFindingsCollection<VulnBaselineFindingDocument>();
    const documents = await collection
      .find({ watcher: WATCHER_NAME, kind: FINDING_KIND })
      .toArray();
    return new Set(documents.map((document) => document.key));
  }

  async recordNewFindings(findings: readonly VulnFinding[]): Promise<void> {
    if (findings.length === 0) return;
    const collection = await getWatchdogFindingsCollection<VulnBaselineFindingDocument>();
    const firstSeenAt = new Date().toISOString();
    await collection.insertMany(
      findings.map((finding) => ({
        watcher: WATCHER_NAME,
        kind: FINDING_KIND,
        key: finding.key,
        advisoryId: finding.advisoryId,
        packageName: finding.packageName,
        severity: finding.severity,
        service: finding.service,
        firstSeenAt,
      })),
    );
  }
}
