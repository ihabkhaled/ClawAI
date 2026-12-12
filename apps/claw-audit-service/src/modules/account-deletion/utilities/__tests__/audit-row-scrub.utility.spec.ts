import { buildAuditRowUpdate } from '../audit-row-scrub.utility';
import { deletedUserPlaceholder } from '../deleted-user-placeholder.utility';

const USER = 'user-1';
const P = 'deleted-user-abc';

describe('buildAuditRowUpdate', () => {
  it('replaces the actor id, drops the address and removes identifying details but keeps the facts', () => {
    const update = buildAuditRowUpdate(
      {
        _id: 'a1',
        userId: USER,
        ipAddress: '203.0.113.9',
        details: {
          email: 'person@example.com',
          userAgent: 'Mozilla',
          IPAddress: '203.0.113.9',
          reason: 'free text',
          provider: 'GEMINI',
          latencyMs: 120,
          nested: { filename: 'cv.pdf', status: 'OK' },
        },
      },
      USER,
      P,
    );

    expect(update).toEqual({
      $set: {
        userId: P,
        details: { provider: 'GEMINI', latencyMs: 120, nested: { status: 'OK' } },
      },
      $unset: { ipAddress: '' },
    });
  });

  it('replaces the id and drops identifying details when the user is the target of someone else action', () => {
    const update = buildAuditRowUpdate(
      {
        _id: 'a2',
        userId: 'admin-9',
        entityId: USER,
        ipAddress: '198.51.100.4',
        details: { targetUserId: USER, previousStatus: 'ACTIVE', email: 'admin@example.com' },
      },
      USER,
      P,
    );

    expect(update).toEqual({
      $set: {
        entityId: P,
        details: { targetUserId: P, previousStatus: 'ACTIVE' },
      },
    });
  });

  it('drops identifying details when the user is named only inside the details', () => {
    const update = buildAuditRowUpdate(
      {
        _id: 'a2b',
        userId: 'admin-9',
        details: { approverUserId: USER, name: 'Some Person', status: 'OK' },
      },
      USER,
      P,
    );

    expect(update).toEqual({ $set: { details: { approverUserId: P, status: 'OK' } } });
  });

  it('keeps identifying details on a row that does not mention the user', () => {
    const update = buildAuditRowUpdate(
      { _id: 'a2c', userId: 'admin-9', details: { name: 'Other Person' } },
      USER,
      P,
    );

    expect(update).toBeNull();
  });

  it('replaces the id inside arrays and nested objects', () => {
    const update = buildAuditRowUpdate(
      {
        _id: 'a3',
        userId: 'admin-9',
        details: { list: [USER, 'other'], deep: { approverUserId: USER } },
      },
      USER,
      P,
    );

    expect(update?.$set?.['details']).toEqual({ list: [P, 'other'], deep: { approverUserId: P } });
  });

  it('returns null for a row that does not mention the user', () => {
    expect(
      buildAuditRowUpdate(
        { _id: 'a4', userId: 'someone-else', details: { targetUserId: 'another' } },
        USER,
        P,
      ),
    ).toBeNull();
  });

  it('removes every trace of the id so the row stops matching (idempotent)', () => {
    const row = { _id: 'a5', userId: USER, entityId: USER, details: { targetUserId: USER } };
    const first = buildAuditRowUpdate(row, USER, P);
    const after = { _id: 'a5', ...(first?.$set as Record<string, unknown>) };

    expect(JSON.stringify(after)).not.toContain(USER);
    expect(buildAuditRowUpdate(after, USER, P)).toBeNull();
  });
});

describe('deletedUserPlaceholder', () => {
  it('is stable for one event, differs between events and never contains the id', () => {
    const first = deletedUserPlaceholder('event-1');

    expect(first).toBe(deletedUserPlaceholder('event-1'));
    expect(first).not.toBe(deletedUserPlaceholder('event-2'));
    expect(first).toMatch(/^deleted-user-[0-9a-f]{32}$/);
  });
});
