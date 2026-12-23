import { AxiosError, type AxiosResponse } from 'axios';
import { FileErrorCode } from '@claw/shared-types';
import { BusinessException } from '../../../../common/errors';
import { ProjectIssueKind } from '../../../project-bundle';
import { VisualCheck, VisualError } from '../../../visuals';
import { LimitUnit } from '../../../../common/enums';
import { FileRenderErrorCode } from '../../enums/file-render-error-code.enum';
import { FileRenderError } from '../../errors/file-render.error';
import { FileJobError } from '../../errors/file-job.error';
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

  it.each([
    [422, ['antivirus_scan'], 'SCAN_REFUSED'],
    [503, ['antivirus_unavailable'], 'SCANNER_UNAVAILABLE'],
  ])('tells a scan verdict (%i) from a failed save', (status, reasonCodes, code) => {
    const error = new AxiosError('bad', 'ERR_BAD_REQUEST', undefined, undefined, {
      status,
      data: { reasonCodes },
    } as AxiosResponse);

    expect(describeGenerationFailure(error).code).toBe(code);
  });

  it('keeps the code, numbers and issues of an expected failure', () => {
    const issues = [{ kind: ProjectIssueKind.MISSING, path: 'app.js' }];
    const params = { limit: 5, got: 9 };

    expect(
      describeGenerationFailure(new FileJobError(FileErrorCode.LIMIT_EXCEEDED, params, { issues })),
    ).toMatchObject({ code: 'LIMIT_EXCEEDED', params, info: { issues } });
    expect(
      describeGenerationFailure(
        new VisualError(FileErrorCode.LIMIT_EXCEEDED, VisualCheck.PNG_SIZE, params),
      ),
    ).toMatchObject({ params: { ...params, reason: VisualCheck.PNG_SIZE } });
    expect(
      describeGenerationFailure(
        new FileRenderError(FileRenderErrorCode.LIMIT_EXCEEDED, 'Too many.', params),
      ),
    ).toEqual({ code: 'LIMIT_EXCEEDED', message: 'Too many.', params });
    expect(
      describeGenerationFailure(new BusinessException('x', 'UNSUPPORTED_FILE_FORMAT')).code,
    ).toBe('UNSUPPORTED_FORMAT');
  });

  it('says the numbers of a limit in the text too, for a client without translations', () => {
    const params = { limit: 1000, got: 1500, what: LimitUnit.LINES };

    expect(
      describeGenerationFailure(new FileJobError(FileErrorCode.LIMIT_EXCEEDED, params)).message,
    ).toBe('The content is over a size limit: 1500 (limit 1000). No file was kept.');
    expect(describeGenerationFailure(new FileJobError(FileErrorCode.LIMIT_EXCEEDED)).message).toBe(
      'The content is over a size limit. No file was kept.',
    );
  });

  it('calls every other error a conversion failure and leaks none of its text', () => {
    const failure = describeGenerationFailure(new Error('/var/data/secret-path broke'));

    expect(failure.code).toBe('CONVERSION_FAILURE');
    expect(failure.message).not.toContain('secret-path');
  });
});
