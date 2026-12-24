import {
  type ArgumentsHost,
  ForbiddenException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IncidentAuditAction } from '../../incidents/enums/incident-audit-action.enum';
import { IncidentAdminDeniedFilter } from '../filters/incident-admin-denied.filter';
import { adminDeniedTarget } from '../utilities/incident-admin-denied.utility';

type Sent = { status?: number; body?: unknown };

function host(request: Record<string, unknown>, sent: Sent): ArgumentsHost {
  const response = {
    headersSent: false,
    status(code: number): unknown {
      sent.status = code;
      return response;
    },
    json(body: unknown): void {
      sent.body = body;
    },
    setHeader: vi.fn(),
    end: vi.fn(),
  };
  return {
    switchToHttp: () => ({ getResponse: () => response, getRequest: () => request }),
  } as unknown as ArgumentsHost;
}

describe('IncidentAdminDeniedFilter (K03, ADV-025, ADV-216)', () => {
  const record = vi.fn(async (_entry: unknown) => undefined);
  const filter = new IncidentAdminDeniedFilter({ record });

  beforeEach(() => {
    record.mockReset();
    record.mockResolvedValue(undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('answers the refused account with the 403 and writes one audit row naming the route pattern', async () => {
    const sent: Sent = {};
    const request = {
      user: { id: 'user-b' },
      method: 'put',
      route: { path: '/incidents/admin/config' },
      originalUrl: '/api/v1/incidents/admin/config?secret=1',
    };

    await filter.catch(new ForbiddenException(), host(request, sent));

    expect(sent.status).toBe(403);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith({
      actorId: 'user-b',
      action: IncidentAuditAction.ADMIN_DENIED,
      target: 'PUT /incidents/admin/config',
    });
    expect(JSON.stringify(record.mock.calls)).not.toContain('secret');
  });

  it('writes no row when nobody was signed in: the token guard answered 401, not this', async () => {
    const sent: Sent = {};

    await filter.catch(new UnauthorizedException(), host({ method: 'GET' }, sent));

    expect(sent.status).toBe(401);
    expect(record).not.toHaveBeenCalled();
  });

  it('writes no row for a failure that is not a refusal of the guards', async () => {
    const sent: Sent = {};

    await filter.catch(new Error('database gone'), host({ user: { id: 'user-b' } }, sent));

    expect(sent.status).toBe(500);
    expect(record).not.toHaveBeenCalled();
  });

  it('still answers 403 when the audit write fails, and logs only the error name', async () => {
    const sent: Sent = {};
    record.mockRejectedValue(new Error('row with the account text'));

    await filter.catch(new ForbiddenException(), host({ user: { id: 'user-b' } }, sent));

    expect(sent.status).toBe(403);
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      expect.not.stringContaining('account text'),
    );
  });

  it('names a request that matched no route by the admin prefix, and keeps the target inside its column', () => {
    expect(adminDeniedTarget('GET', undefined)).toBe('GET incidents/admin');
    expect(adminDeniedTarget(undefined, { path: 'x'.repeat(500) }).length).toBeLessThanOrEqual(128);
  });
});
