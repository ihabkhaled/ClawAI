import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createTailErrorHandler, isMissingFileError, isPermissionError } from '../tail-errors';

const { warn, error } = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn() }));
vi.mock('../../../shared/logger', () => ({ logger: { warn, error } }));

function errno(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(code), { code });
}

beforeEach(() => {
  warn.mockClear();
  error.mockClear();
});

describe('tail error handling', () => {
  it('warns once per path for ENOENT and never logs an error', () => {
    const warned = new Set<string>();
    const handle = createTailErrorHandler('/var/log/a.log', warned);
    handle(errno('ENOENT'));
    handle(errno('ENOENT'));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
    createTailErrorHandler('/var/log/b.log', warned)(errno('ENOENT'));
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('keeps EACCES and other errors at error level', () => {
    const handle = createTailErrorHandler('/var/log/auth.log', new Set());
    handle(errno('EACCES'));
    handle(new Error('boom'));
    expect(error).toHaveBeenCalledTimes(2);
    expect(warn).not.toHaveBeenCalled();
  });

  it('classifies error codes', () => {
    expect(isMissingFileError(errno('ENOENT'))).toBe(true);
    expect(isPermissionError(errno('EACCES'))).toBe(true);
    expect(isPermissionError(errno('ENOENT'))).toBe(false);
  });
});
