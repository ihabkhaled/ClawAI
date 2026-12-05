import { describe, expect, it } from 'vitest';
import { WatchdogHttpError } from '../types/http-route.types.js';
import {
  validateWatchdogModelRoleConfigBody,
  validateWatchdogRoleParam,
} from '../validation/validate-watchdog-model-role-config-input.js';

describe('validateWatchdogRoleParam', () => {
  it('accepts a well-formed role slug', () => {
    expect(validateWatchdogRoleParam('triage')).toBe('triage');
    expect(validateWatchdogRoleParam('deep-analysis')).toBe('deep-analysis');
  });

  it('rejects an empty, too-short, uppercase or malformed role', () => {
    for (const bad of ['', 'a', 'Triage', 'triage_bad', '-triage', 'triage-']) {
      expect(() => validateWatchdogRoleParam(bad)).toThrow(WatchdogHttpError);
    }
  });

  it('rejects a role longer than 64 characters', () => {
    expect(() => validateWatchdogRoleParam('a'.repeat(65))).toThrow(WatchdogHttpError);
  });
});

describe('validateWatchdogModelRoleConfigBody', () => {
  const validRef = { connector: 'OLLAMA_CLOUD', model: 'llama3.1' };

  it('accepts a body with a primary and no fallbacks', () => {
    const result = validateWatchdogModelRoleConfigBody({ primary: validRef });
    expect(result).toEqual({ primary: validRef, fallbacks: [] });
  });

  it('accepts a body with primary and up to 3 fallbacks', () => {
    const result = validateWatchdogModelRoleConfigBody({
      primary: validRef,
      fallbacks: [validRef, validRef, validRef],
    });
    expect(result.fallbacks).toHaveLength(3);
  });

  it('rejects a body with more than 3 fallbacks', () => {
    expect(() =>
      validateWatchdogModelRoleConfigBody({
        primary: validRef,
        fallbacks: [validRef, validRef, validRef, validRef],
      }),
    ).toThrow(WatchdogHttpError);
  });

  it('rejects a missing primary', () => {
    expect(() => validateWatchdogModelRoleConfigBody({})).toThrow(WatchdogHttpError);
  });

  it('rejects a primary missing connector or model', () => {
    expect(() => validateWatchdogModelRoleConfigBody({ primary: { connector: 'X' } })).toThrow(
      WatchdogHttpError,
    );
    expect(() => validateWatchdogModelRoleConfigBody({ primary: { model: 'Y' } })).toThrow(
      WatchdogHttpError,
    );
  });

  it('rejects a non-object body', () => {
    expect(() => validateWatchdogModelRoleConfigBody(null)).toThrow(WatchdogHttpError);
    expect(() => validateWatchdogModelRoleConfigBody('oops')).toThrow(WatchdogHttpError);
  });

  it('rejects fallbacks that is not an array', () => {
    expect(() =>
      validateWatchdogModelRoleConfigBody({ primary: validRef, fallbacks: 'nope' }),
    ).toThrow(WatchdogHttpError);
  });

  it('reports field-grouped details on failure', () => {
    try {
      validateWatchdogModelRoleConfigBody({});
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(WatchdogHttpError);
      const httpError = error as WatchdogHttpError;
      expect(httpError.status).toBe(400);
      expect(httpError.errorCode).toBe('VALIDATION_FAILED');
      expect(httpError.details?.['fieldErrors']).toBeDefined();
    }
  });
});
