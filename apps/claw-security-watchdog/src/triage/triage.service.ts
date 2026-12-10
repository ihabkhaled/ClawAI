import { randomUUID } from 'node:crypto';
import { HttpError } from '../alerting/http/http-error';
import { logger } from '../shared/logger';
import { clearSuppressionCache } from './suppression';
import { ACTIVE_SUPPRESSIONS_CAP, FALSE_POSITIVE_ROWS_CAP } from './triage.constants';
import type {
  AlertFacts,
  NewSuppression,
  Resolution,
  StoredNote,
  StoredResolution,
  SuppressionRule,
  TriageAction,
  TriageDeps,
} from './triage.types';

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export interface NoteView {
  id: string;
  text: string;
  authorId: string;
  at: string;
}

export interface TriageView {
  notes: NoteView[];
  snoozedUntil: string | null;
  resolution: null | { resolution: Resolution; reason: string; at: string; authorId: string };
}

export type SuppressionView = Omit<
  SuppressionRule,
  'createdAt' | 'expiresAt' | 'revokedAt' | 'revokedBy'
> & { createdAt: string; expiresAt: string; revokedAt: string | null };

export interface FalsePositiveRow {
  kind: string;
  pattern: string | null;
  count: number;
  lastAt: string;
}

const toNoteView = (note: StoredNote): NoteView => ({ ...note, at: note.at.toISOString() });

function toSuppressionView(rule: SuppressionRule): SuppressionView {
  return {
    id: rule.id,
    kind: rule.kind,
    source: rule.source,
    pathPrefix: rule.pathPrefix,
    reason: rule.reason,
    authorId: rule.authorId,
    createdAt: rule.createdAt.toISOString(),
    expiresAt: rule.expiresAt.toISOString(),
    revokedAt: rule.revokedAt?.toISOString() ?? null,
    hits: rule.hits,
  };
}

async function audit(
  deps: TriageDeps,
  action: TriageAction,
  targetIds: string[],
  adminId: string,
): Promise<void> {
  logger.info({ action, targetIds, adminId }, 'triage: change');
  await deps.repository.recordAudit({ action, targetIds, adminId, at: deps.now() });
}

async function requireAlert(deps: TriageDeps, id: string): Promise<AlertFacts> {
  const alert = await deps.repository.findAlert(id);
  if (alert === null) {
    throw new HttpError(404, 'WATCHDOG_ALERT_NOT_FOUND', 'Alert not found');
  }
  return alert;
}

export async function addNote(
  deps: TriageDeps,
  alertId: string,
  text: string,
  adminId: string,
): Promise<{ notes: NoteView[] }> {
  await requireAlert(deps, alertId);
  const note = { id: randomUUID(), text, authorId: adminId, at: deps.now() };
  const notes = await deps.repository.addNote(alertId, note);
  await audit(deps, 'note-added', [alertId], adminId);
  return { notes: notes.map(toNoteView) };
}

export async function snoozeAlert(
  deps: TriageDeps,
  alertId: string,
  minutes: number,
  adminId: string,
): Promise<{ snoozedUntil: string }> {
  await requireAlert(deps, alertId);
  const at = deps.now();
  const until = new Date(at.getTime() + minutes * MINUTE_MS);
  await deps.repository.setSnooze(alertId, { until, authorId: adminId, at });
  await audit(deps, 'snoozed', [alertId], adminId);
  return { snoozedUntil: until.toISOString() };
}

export async function resolveAlert(
  deps: TriageDeps,
  alertId: string,
  input: { resolution: Resolution; reason: string },
  adminId: string,
): Promise<{ resolution: Resolution; reason: string; at: string }> {
  const alert = await requireAlert(deps, alertId);
  const at = deps.now();
  await deps.repository.setResolution(alertId, { ...input, ...alert, authorId: adminId, at });
  await audit(deps, 'resolved', [alertId], adminId);
  return { ...input, at: at.toISOString() };
}

export async function getTriage(deps: TriageDeps, alertId: string): Promise<TriageView> {
  await requireAlert(deps, alertId);
  const document = await deps.repository.findTriage(alertId);
  const until = document?.snooze?.until;
  const resolution = document?.resolution;
  return {
    notes: (document?.notes ?? []).map(toNoteView),
    // A snooze that has run out is over.
    snoozedUntil:
      until !== undefined && until.getTime() > deps.now().getTime() ? until.toISOString() : null,
    resolution:
      resolution === undefined
        ? null
        : {
            resolution: resolution.resolution,
            reason: resolution.reason,
            at: resolution.at.toISOString(),
            authorId: resolution.authorId,
          },
  };
}

export async function bulkAcknowledge(
  deps: TriageDeps,
  ids: string[],
  adminId: string,
): Promise<{ acknowledged: number }> {
  const acknowledged = await deps.repository.acknowledgeAlerts(ids, adminId, deps.now());
  await audit(deps, 'bulk-acknowledged', ids, adminId);
  return { acknowledged };
}

export async function listSuppressions(deps: TriageDeps): Promise<{ items: SuppressionView[] }> {
  const rules = await deps.repository.listSuppressions();
  return { items: rules.map(toSuppressionView) };
}

export async function createSuppression(
  deps: TriageDeps,
  { days, ...input }: NewSuppression,
  adminId: string,
): Promise<SuppressionView> {
  const createdAt = deps.now();
  const active = await deps.repository.listActiveSuppressions(createdAt);
  if (active.length >= ACTIVE_SUPPRESSIONS_CAP) {
    throw new HttpError(409, 'WATCHDOG_SUPPRESSION_LIMIT', 'Too many active suppression rules');
  }
  const rule: SuppressionRule = {
    ...input,
    id: randomUUID(),
    authorId: adminId,
    createdAt,
    expiresAt: new Date(createdAt.getTime() + days * DAY_MS),
    revokedAt: null,
    revokedBy: null,
    hits: 0,
  };
  await deps.repository.insertSuppression(rule);
  clearSuppressionCache();
  await audit(deps, 'suppression-created', [rule.id], adminId);
  return toSuppressionView(rule);
}

/** Revoking twice answers with the rule as it is: the first revocation stands. */
export async function revokeSuppression(
  deps: TriageDeps,
  id: string,
  adminId: string,
): Promise<SuppressionView> {
  const revoked = await deps.repository.revokeSuppression(id, adminId, deps.now());
  if (revoked !== null) {
    clearSuppressionCache();
    await audit(deps, 'suppression-revoked', [id], adminId);
    return toSuppressionView(revoked);
  }
  const existing = await deps.repository.findSuppression(id);
  if (existing === null) {
    throw new HttpError(404, 'WATCHDOG_SUPPRESSION_NOT_FOUND', 'Suppression rule not found');
  }
  return toSuppressionView(existing);
}

/** False-positive marks counted per detector kind and matched pattern, most frequent first. */
export function groupFalsePositives(resolutions: readonly StoredResolution[]): FalsePositiveRow[] {
  const rows = new Map<
    string,
    { kind: string; pattern: string | null; count: number; last: Date }
  >();
  for (const { kind, pattern, at } of resolutions) {
    const key = JSON.stringify([kind, pattern]);
    const row = rows.get(key) ?? { kind, pattern, count: 0, last: at };
    row.count += 1;
    if (at > row.last) row.last = at;
    rows.set(key, row);
  }
  return [...rows.values()]
    .sort((a, b) => b.count - a.count || b.last.getTime() - a.last.getTime())
    .slice(0, FALSE_POSITIVE_ROWS_CAP)
    .map(({ last, ...row }) => ({ ...row, lastAt: last.toISOString() }));
}

export async function falsePositiveReport(
  deps: TriageDeps,
): Promise<{ items: FalsePositiveRow[] }> {
  return { items: groupFalsePositives(await deps.repository.listFalsePositives()) };
}
