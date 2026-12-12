import { ACCOUNT_DELETION_BATCH_SIZE } from '../../constants/account-deletion.constants';
import { drainInBatches } from '../drain-in-batches.utility';

describe('drainInBatches', () => {
  it('stops at once when nothing is found', async () => {
    const remove = vi.fn();

    await expect(drainInBatches(async () => [], remove)).resolves.toBe(0);
    expect(remove).not.toHaveBeenCalled();
  });

  it('stops after a short batch without asking again', async () => {
    const find = vi.fn().mockResolvedValue(['a']);
    const remove = vi.fn().mockResolvedValue({ count: 1 });

    await expect(drainInBatches(find, remove)).resolves.toBe(1);
    expect(find).toHaveBeenCalledTimes(1);
  });

  it('keeps going while batches are full and sums what was removed', async () => {
    const full = Array.from({ length: ACCOUNT_DELETION_BATCH_SIZE }, (_, i) => `x${i}`);
    const find = vi.fn().mockResolvedValueOnce(full).mockResolvedValueOnce(['y']);
    const remove = vi
      .fn()
      .mockResolvedValueOnce({ count: ACCOUNT_DELETION_BATCH_SIZE })
      .mockResolvedValueOnce({ count: 1 });

    await expect(drainInBatches(find, remove)).resolves.toBe(ACCOUNT_DELETION_BATCH_SIZE + 1);
  });

  it('throws when the cap is reached with rows still left', async () => {
    const full = Array.from({ length: ACCOUNT_DELETION_BATCH_SIZE }, (_, i) => `x${i}`);

    await expect(
      drainInBatches(
        async () => full,
        async () => ({ count: 1 }),
      ),
    ).rejects.toThrow('Account deletion batch limit reached');
  });
});
