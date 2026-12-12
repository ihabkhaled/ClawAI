import { purgeInBatches } from '../purge-in-batches.utility';

describe('purgeInBatches', () => {
  it('removes full batches until a short one arrives', async () => {
    const find = vi
      .fn<(take: number) => Promise<string[]>>()
      .mockResolvedValueOnce(['a', 'b'])
      .mockResolvedValueOnce(['c']);
    const remove = vi.fn(async (ids: string[]) => ids.length);

    const outcome = await purgeInBatches(find, remove, 2, 10);

    expect(outcome).toEqual({ removed: 3, exhausted: false });
    expect(find).toHaveBeenCalledWith(2);
    expect(remove).toHaveBeenNthCalledWith(1, ['a', 'b']);
  });

  it('does nothing when there is nothing left', async () => {
    const remove = vi.fn();

    const outcome = await purgeInBatches(async () => [], remove, 2, 10);

    expect(outcome).toEqual({ removed: 0, exhausted: false });
    expect(remove).not.toHaveBeenCalled();
  });

  it('stops at the batch cap and says so', async () => {
    const find = vi.fn(async () => ['a', 'b']);
    const remove = vi.fn(async () => 0);

    const outcome = await purgeInBatches(find, remove, 2, 3);

    expect(outcome.exhausted).toBe(true);
    expect(find).toHaveBeenCalledTimes(3);
  });

  it('lets a find failure propagate', async () => {
    await expect(
      purgeInBatches(
        async () => {
          throw new Error('db down');
        },
        vi.fn(),
        2,
        3,
      ),
    ).rejects.toThrow('db down');
  });
});
