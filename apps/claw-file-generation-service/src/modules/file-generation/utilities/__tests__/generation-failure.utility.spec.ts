import { AxiosError, type AxiosResponse } from 'axios';
import { describeGenerationFailure } from '../generation-failure.utility';

describe('describeGenerationFailure', () => {
  it('says saving took too long for a storage timeout', () => {
    const error = new AxiosError('timeout of 30000ms exceeded', 'ECONNABORTED');

    expect(describeGenerationFailure(error).code).toBe('STORAGE_TIMEOUT');
  });

  it('says saving failed, with the status, when storage refused', () => {
    const error = new AxiosError('bad', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 413,
    } as AxiosResponse);

    expect(describeGenerationFailure(error)).toMatchObject({ code: 'STORAGE_FAILED' });
    expect(describeGenerationFailure(error).message).toContain('HTTP 413');
  });

  it('calls every other error a conversion failure and leaks none of its text', () => {
    const failure = describeGenerationFailure(new Error('/var/data/secret-path broke'));

    expect(failure.code).toBe('CONVERSION_FAILURE');
    expect(failure.message).not.toContain('secret-path');
  });
});
