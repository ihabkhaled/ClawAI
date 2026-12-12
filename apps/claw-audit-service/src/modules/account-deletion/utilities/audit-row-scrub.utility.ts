import {
  AUDIT_DETAILS_MAX_DEPTH,
  AUDIT_IDENTIFYING_DETAIL_KEYS,
} from '../constants/account-deletion.constants';
import type {
  AuditRowSnapshot,
  AuditRowUpdate,
  ScrubResult,
} from '../types/account-deletion.types';

function scrubValue(
  value: unknown,
  userId: string,
  placeholder: string,
  stripIdentifying: boolean,
  depth: number,
): ScrubResult {
  if (value === userId) return { value: placeholder, changed: true };
  if (depth >= AUDIT_DETAILS_MAX_DEPTH || typeof value !== 'object' || value === null) {
    return { value, changed: false };
  }
  if (Array.isArray(value)) {
    let changed = false;
    const items = value.map((item: unknown) => {
      const scrubbed = scrubValue(item, userId, placeholder, stripIdentifying, depth + 1);
      changed = changed || scrubbed.changed;
      return scrubbed.value;
    });
    return { value: items, changed };
  }
  const entries = Object.entries(value);
  const kept = entries.filter(
    ([key]) => !(stripIdentifying && AUDIT_IDENTIFYING_DETAIL_KEYS.has(key.toLowerCase())),
  );
  let changed = kept.length !== entries.length;
  const scrubbed = kept.map(([key, entry]): [string, unknown] => {
    const result = scrubValue(entry, userId, placeholder, stripIdentifying, depth + 1);
    changed = changed || result.changed;
    return [key, result.value];
  });
  const output = Object.fromEntries(scrubbed);
  return { value: changed ? output : value, changed };
}

function mentionsUser(details: unknown, userId: string, placeholder: string): boolean {
  return scrubValue(details, userId, placeholder, false, 0).changed;
}

/**
 * What to change on one audit row so it no longer names the deleted user. The action, severity and
 * time are never touched. Where the user is the actor (`userId`), the address goes; on every row
 * that names the user in any role, the identifying or free-text details go too (a target row's
 * e-mail or name can be the target's). Returns null when the row does not mention the user.
 */
export function buildAuditRowUpdate(
  row: AuditRowSnapshot,
  userId: string,
  placeholder: string,
): AuditRowUpdate | null {
  const actor = row.userId === userId;
  const $set: Record<string, unknown> = {};
  const $unset: Record<string, ''> = {};
  if (actor) {
    $set['userId'] = placeholder;
    if (row.ipAddress !== undefined) $unset['ipAddress'] = '';
  }
  if (row.entityId === userId) $set['entityId'] = placeholder;
  if (row.details !== undefined) {
    const names =
      actor || row.entityId === userId || mentionsUser(row.details, userId, placeholder);
    const details = scrubValue(row.details, userId, placeholder, names, 0);
    if (details.changed) $set['details'] = details.value;
  }
  if (Object.keys($set).length === 0 && Object.keys($unset).length === 0) return null;
  return {
    ...(Object.keys($set).length > 0 ? { $set } : {}),
    ...(Object.keys($unset).length > 0 ? { $unset } : {}),
  };
}
