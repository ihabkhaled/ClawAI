import { updateIncidentConfigSchema } from '../incident-admin.dto';
import { incidentBatchSchema } from '../incident-event.dto';
import { incidentEventPageSchema } from '../incident-page.dto';

const event = {
  event_id: '6f1c1d0e-0000-4000-8000-00000000000a',
  event_type: 'TOOL_CALL',
  observed_at: '2026-12-23T10:00:00.000Z',
  sequence: 1,
  extension_version: '1.2.3',
  os_family: 'WINDOWS',
  tool_name: 'edit_file',
  error_code: 'TIMEOUT',
  message: 'the tool timed out',
  attempt_count: 1,
  outcome: 'FAILURE',
  retryable: true,
  consent_category: 'DIAGNOSTICS',
};
const batch = (change: Record<string, unknown> = {}): Record<string, unknown> => ({
  schema_version: 1,
  installation_id: '6f1c1d0e-0000-4000-8000-000000000001',
  events: [{ ...event, ...change }],
});
const accepts = (value: unknown): boolean => incidentBatchSchema.safeParse(value).success;

describe('incidentBatchSchema', () => {
  it('accepts a minimal and a hinted event', () => {
    expect(accepts(batch())).toBe(true);
    expect(accepts(batch({ severity_hint: 'HIGH', recovery_result: 'RECOVERED' }))).toBe(true);
  });

  // ADV-021, ADV-069, ADV-092.
  it.each([
    'tenant_id',
    'user_id',
    'role',
    'severity',
    'final_severity',
    'approval',
    'destination',
    'repository_path',
    '$where',
  ])('refuses the unknown event field %s', (field) => {
    expect(accepts(batch({ [field]: 'x' }))).toBe(false);
  });

  // ADV-068.
  it('refuses an unknown top-level field and another contract version', () => {
    expect(accepts({ ...batch(), tenant: 'x' })).toBe(false);
    expect(accepts({ ...batch(), schema_version: 2 })).toBe(false);
  });

  // ADV-070, 071, 074, 077, 090, 091, 236.
  it.each([
    ['event_id', "1' OR '1'='1"],
    ['event_type', 'DEPLOY'],
    ['tool_name', 'rm -rf / `id`'],
    ['tool_name', { $ne: null }],
    ['error_code', 'x; DROP TABLE incidents'],
    ['stack_fingerprint', 'not-a-hash'],
    ['evidence_ref', 'https://example.test/x'],
    ['evidence_ref', '../../etc/passwd'],
    ['observed_at', 'yesterday'],
    ['observed_at', -1],
    ['attempt_count', -1],
    ['attempt_count', 1.5],
    ['attempt_count', 2 ** 53],
    ['attempt_count', '1'],
    ['message', 'x'.repeat(4001)],
    ['log_tail', 'x'.repeat(8001)],
  ])('refuses a bad %s (case %#)', (field, value) => {
    expect(accepts(batch({ [field]: value }))).toBe(false);
  });

  it('refuses an empty batch and one past the ceiling', () => {
    const withEvents = (count: number): unknown => ({
      ...batch(),
      events: Array.from({ length: count }, () => event),
    });

    expect(accepts(withEvents(0))).toBe(false);
    expect(accepts(withEvents(50))).toBe(true);
    expect(accepts(withEvents(51))).toBe(false);
  });
});

describe('updateIncidentConfigSchema', () => {
  const change = { expectedVersion: 0, reason: 'turning on for the pilot' };
  const accepted = (value: unknown): boolean => updateIncidentConfigSchema.safeParse(value).success;

  it('accepts a switch and an enrolment list', () => {
    expect(accepted({ ...change, key: 'ingest', value: 'ON' })).toBe(true);
    expect(accepted({ ...change, key: 'enrolled_users', value: ['user-1'] })).toBe(true);
    expect(accepted({ ...change, key: 'enrolled_users', value: '*' })).toBe(true);
  });

  it.each([
    { ...change, key: 'ingest', value: '*' },
    { ...change, key: 'enrolled_users', value: 'ON' },
    { ...change, key: 'enrolled_users', value: ['a,b'] },
    { ...change, key: 'unknown', value: 'ON' },
    { key: 'ingest', value: 'ON', expectedVersion: 0 },
    { ...change, key: 'ingest', value: 'ON', reason: 'short' },
  ])('refuses %j', (value) => {
    expect(accepted(value)).toBe(false);
  });
});

describe('incidentEventPageSchema', () => {
  // ADV-095.
  it('defaults the limit and refuses an over-large, repeated or unknown parameter', () => {
    expect(incidentEventPageSchema.parse({})).toEqual({ limit: 25 });
    expect(incidentEventPageSchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(incidentEventPageSchema.safeParse({ limit: ['1', '2'] }).success).toBe(false);
    expect(incidentEventPageSchema.safeParse({ sort: 'id' }).success).toBe(false);
  });
});
