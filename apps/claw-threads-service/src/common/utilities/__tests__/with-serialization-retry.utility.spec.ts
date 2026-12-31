import { ServiceUnavailableException } from '@nestjs/common';

import { isWriteConflict, withSerializationRetry } from '../with-serialization-retry.utility';

/** 40001 serialization failure, 40P01 deadlock, 23505 unique violation, 23503 foreign key. */
const failed = (sqlState: string) => Object.assign(new Error('x'), { sqlState });

describe('withSerializationRetry', () => {
  it('returns the first result without waiting', async () => {
    const task = vi.fn().mockResolvedValue('ok');

    await expect(withSerializationRetry(task, 3, 1)).resolves.toBe('ok');
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('recognises only the two write-conflict codes', () => {
    expect(isWriteConflict(failed('40001'))).toBe(true);
    expect(isWriteConflict(failed('40P01'))).toBe(true);
    expect(isWriteConflict(failed('23505'))).toBe(true);
    expect(isWriteConflict(failed('23503'))).toBe(false);
    expect(isWriteConflict(new Error('40001'))).toBe(false);
    expect(isWriteConflict('40001')).toBe(false);
  });

  it('retries a conflict and stops at the first success', async () => {
    const task = vi.fn().mockRejectedValueOnce(failed('40001')).mockResolvedValueOnce('done');

    await expect(withSerializationRetry(task, 3, 1)).resolves.toBe('done');
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('turns exhausted conflicts into a 503, with exactly the allowed attempts', async () => {
    const task = vi.fn().mockRejectedValue(failed('40001'));

    await expect(withSerializationRetry(task, 3, 1)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(task).toHaveBeenCalledTimes(3);
  });

  it('throws any other error at once', async () => {
    const task = vi.fn().mockRejectedValue(failed('23503'));

    await expect(withSerializationRetry(task, 3, 1)).rejects.toMatchObject({ sqlState: '23503' });
    expect(task).toHaveBeenCalledTimes(1);
  });
});
