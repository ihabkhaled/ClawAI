import { type ArgumentsHost, HttpStatus } from '@nestjs/common';
import { SettingErrorCode, SettingsError } from '@claw/shared-settings';
import { describe, expect, it, vi } from 'vitest';

import { BusinessException } from '../../../common/errors';
import { GlobalExceptionFilter } from '../global-exception.filter';

function run(exception: unknown): { status: number; body: Record<string, unknown> } {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const host = {
    switchToHttp: () => ({ getResponse: () => ({ headersSent: false, status }) }),
  } as unknown as ArgumentsHost;
  new GlobalExceptionFilter().catch(exception, host);
  return {
    status: (status.mock.calls[0] as unknown as [number])[0],
    body: json.mock.calls[0]?.[0] as Record<string, unknown>,
  };
}

describe('GlobalExceptionFilter on the settings registry', () => {
  it('carries the bounds and the current version of a refused setting write, and nothing else from details', () => {
    const { status, body } = run(
      new BusinessException(
        'too high',
        SettingErrorCode.OutOfBounds,
        HttpStatus.BAD_REQUEST,
        undefined,
        { min: 1, max: 50, currentVersion: 3, internalRatio: 12 },
      ),
    );
    expect(status).toBe(400);
    expect(body).toMatchObject({
      code: SettingErrorCode.OutOfBounds,
      message: 'too high',
      min: 1,
      max: 50,
      currentVersion: 3,
    });
    expect(body).not.toHaveProperty('internalRatio');
    expect(body).not.toHaveProperty('details');
  });

  it('adds no setting field to an ordinary business error', () => {
    const { body } = run(new BusinessException('nope', 'CODE_X'));
    for (const field of ['min', 'max', 'currentVersion', 'details']) {
      expect(body).not.toHaveProperty(field);
    }
  });

  it('answers 503 SETTING_UNAVAILABLE for a fail-closed key before the table has loaded, naming no key', () => {
    const { status, body } = run(
      new SettingsError(SettingErrorCode.Unavailable, 'not loaded', 'chat.someKey'),
    );
    expect(status).toBe(503);
    expect(body).toMatchObject({ statusCode: 503, code: 'SETTING_UNAVAILABLE' });
    expect(JSON.stringify(body)).not.toContain('chat.someKey');
  });
});
