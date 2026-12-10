import type {
  AlertFacts,
  SuppressionRule,
  TriageAuditEntry,
  TriageDocument,
  TriageRepositoryPort,
} from '../../triage.types';

/** In-memory stand-in for the Mongo repository. */
export class FakeTriageRepository implements TriageRepositoryPort {
  readonly alerts = new Map<string, AlertFacts & { acknowledgedBy: string | null }>();
  readonly triage = new Map<string, TriageDocument>();
  readonly rules = new Map<string, SuppressionRule>();
  readonly audit: TriageAuditEntry[] = [];
  failReads = false;

  addAlert(id: string, kind = 'attack-signature', pattern: string | null = 'p1'): void {
    this.alerts.set(id, { kind, pattern, acknowledgedBy: null });
  }

  private document(alertId: string): TriageDocument {
    const document = this.triage.get(alertId) ?? { _id: alertId };
    this.triage.set(alertId, document);
    return document;
  }

  async findAlert(id: string): Promise<AlertFacts | null> {
    const alert = this.alerts.get(id);
    return alert === undefined ? null : { kind: alert.kind, pattern: alert.pattern };
  }

  async findTriage(alertId: string): Promise<TriageDocument | null> {
    return this.triage.get(alertId) ?? null;
  }

  addNote: TriageRepositoryPort['addNote'] = async (alertId, note) => {
    const document = this.document(alertId);
    document.notes = [...(document.notes ?? []), note];
    return document.notes;
  };

  setSnooze: TriageRepositoryPort['setSnooze'] = async (alertId, snooze) => {
    this.document(alertId).snooze = snooze;
  };

  setResolution: TriageRepositoryPort['setResolution'] = async (alertId, resolution) => {
    this.document(alertId).resolution = resolution;
  };

  async acknowledgeAlerts(ids: string[], adminId: string): Promise<number> {
    const open = ids.flatMap((id) => {
      const alert = this.alerts.get(id);
      return alert?.acknowledgedBy === null ? [alert] : [];
    });
    for (const alert of open) alert.acknowledgedBy = adminId;
    return open.length;
  }

  listFalsePositives: TriageRepositoryPort['listFalsePositives'] = async () =>
    [...this.triage.values()].flatMap((document) =>
      document.resolution?.resolution === 'false-positive' ? [document.resolution] : [],
    );

  async listSuppressions(): Promise<SuppressionRule[]> {
    return [...this.rules.values()];
  }

  async listActiveSuppressions(now: Date): Promise<SuppressionRule[]> {
    if (this.failReads) throw new Error('mongo down');
    return [...this.rules.values()].filter(
      (rule) => rule.revokedAt === null && rule.expiresAt > now,
    );
  }

  async insertSuppression(rule: SuppressionRule): Promise<void> {
    this.rules.set(rule.id, { ...rule });
  }

  async findSuppression(id: string): Promise<SuppressionRule | null> {
    return this.rules.get(id) ?? null;
  }

  async revokeSuppression(id: string, adminId: string, at: Date): Promise<SuppressionRule | null> {
    const rule = this.rules.get(id);
    if (rule?.revokedAt !== null) return null;
    rule.revokedAt = at;
    rule.revokedBy = adminId;
    return rule;
  }

  async addSuppressionHit(id: string): Promise<void> {
    const rule = this.rules.get(id);
    if (rule !== undefined) rule.hits += 1;
  }

  async recordAudit(entry: TriageAuditEntry): Promise<void> {
    this.audit.push(entry);
  }
}
