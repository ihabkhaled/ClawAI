import { RunLedgerSweeper } from '../run-ledger-sweeper.manager';

const NOW = new Date('2026-12-23T10:00:00.000Z');
const RETENTION_MS = 30 * 60_000;

function build(deleteExpired = vi.fn().mockResolvedValue(0)) {
  const load = vi.fn().mockResolvedValue({ retentionMs: RETENTION_MS });
  return {
    deleteExpired,
    load,
    sweeper: new RunLedgerSweeper({ deleteExpired } as never, { load } as never),
  };
}

describe('RunLedgerSweeper', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('removes what is past its time and says how many', async () => {
    const { deleteExpired, sweeper } = build(vi.fn().mockResolvedValue(7));
    await expect(sweeper.sweep(NOW)).resolves.toBe(7);
    expect(deleteExpired).toHaveBeenCalledWith(NOW);
  });

  it('sweeps at start and again after the retention setting', async () => {
    const { deleteExpired, sweeper } = build();
    sweeper.onModuleInit();
    await vi.advanceTimersByTimeAsync(RETENTION_MS - 1);
    expect(deleteExpired).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(deleteExpired).toHaveBeenCalledTimes(2);
    sweeper.onModuleDestroy();
  });

  it('keeps going when the database fails, for the sweep and for the setting', async () => {
    const { deleteExpired, load, sweeper } = build(vi.fn().mockRejectedValue(new Error('down')));
    load.mockRejectedValueOnce(new Error('down'));
    sweeper.onModuleInit();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(deleteExpired).toHaveBeenCalledTimes(2);
    sweeper.onModuleDestroy();
  });

  it('starts no timer once it is stopped', async () => {
    const { deleteExpired, sweeper } = build();
    sweeper.onModuleInit();
    sweeper.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(RETENTION_MS * 3);
    expect(deleteExpired).toHaveBeenCalledTimes(1);
  });
});
