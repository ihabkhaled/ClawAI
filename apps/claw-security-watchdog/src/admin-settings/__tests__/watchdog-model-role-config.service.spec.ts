import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WatchdogHttpError } from '../types/http-route.types.js';

const listMock = vi.fn();
const findByRoleMock = vi.fn();
const upsertMock = vi.fn();
const deleteMock = vi.fn();

vi.mock('../repositories/watchdog-model-role-config.repository.js', () => ({
  listWatchdogModelRoleConfigs: listMock,
  findWatchdogModelRoleConfigByRole: findByRoleMock,
  upsertWatchdogModelRoleConfig: upsertMock,
  deleteWatchdogModelRoleConfig: deleteMock,
}));

const PRIMARY = { connector: 'OLLAMA_CLOUD', model: 'llama3.1' };

function document(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    _id: 'triage',
    role: 'triage',
    primary: PRIMARY,
    fallbacks: [],
    updatedByUserId: 'admin-1',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

describe('watchdog-model-role-config.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists all roles mapped to view shape', async () => {
    listMock.mockResolvedValue([document()]);
    const { listWatchdogModelRoles } =
      await import('../services/watchdog-model-role-config.service.js');

    const result = await listWatchdogModelRoles();

    expect(result).toEqual([
      {
        id: 'triage',
        role: 'triage',
        primary: PRIMARY,
        fallbacks: [],
        updatedByUserId: 'admin-1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
  });

  it('getWatchdogModelRole throws 404 for a missing role', async () => {
    findByRoleMock.mockResolvedValue(null);
    const { getWatchdogModelRole } =
      await import('../services/watchdog-model-role-config.service.js');

    await expect(getWatchdogModelRole('missing')).rejects.toMatchObject({ status: 404 });
  });

  it('getWatchdogModelRole returns the view for an existing role', async () => {
    findByRoleMock.mockResolvedValue(document());
    const { getWatchdogModelRole } =
      await import('../services/watchdog-model-role-config.service.js');

    const result = await getWatchdogModelRole('triage');

    expect(result.role).toBe('triage');
  });

  it('putWatchdogModelRole validates the body before calling the repository', async () => {
    const { putWatchdogModelRole } =
      await import('../services/watchdog-model-role-config.service.js');

    await expect(putWatchdogModelRole('triage', {}, 'admin-1')).rejects.toBeInstanceOf(
      WatchdogHttpError,
    );
    expect(upsertMock).not.toHaveBeenCalled();
  });

  it('putWatchdogModelRole upserts a valid body', async () => {
    upsertMock.mockResolvedValue(document());
    const { putWatchdogModelRole } =
      await import('../services/watchdog-model-role-config.service.js');

    const result = await putWatchdogModelRole(
      'triage',
      { primary: PRIMARY, fallbacks: [] },
      'admin-1',
    );

    expect(upsertMock).toHaveBeenCalledWith('triage', PRIMARY, [], 'admin-1');
    expect(result.id).toBe('triage');
  });

  it('deleteWatchdogModelRole throws 404 when nothing was deleted', async () => {
    deleteMock.mockResolvedValue(false);
    const { deleteWatchdogModelRole } =
      await import('../services/watchdog-model-role-config.service.js');

    await expect(deleteWatchdogModelRole('missing')).rejects.toMatchObject({ status: 404 });
  });

  it('deleteWatchdogModelRole resolves when something was deleted', async () => {
    deleteMock.mockResolvedValue(true);
    const { deleteWatchdogModelRole } =
      await import('../services/watchdog-model-role-config.service.js');

    await expect(deleteWatchdogModelRole('triage')).resolves.toBeUndefined();
  });
});
