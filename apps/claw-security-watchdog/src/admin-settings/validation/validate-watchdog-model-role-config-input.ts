import {
  WATCHDOG_CONNECTOR_MAX_LENGTH,
  WATCHDOG_CONNECTOR_MIN_LENGTH,
  WATCHDOG_MAX_FALLBACKS,
  WATCHDOG_MODEL_MAX_LENGTH,
  WATCHDOG_MODEL_MIN_LENGTH,
  WATCHDOG_MODEL_ROLE_MAX_LENGTH,
  WATCHDOG_MODEL_ROLE_MIN_LENGTH,
  WATCHDOG_MODEL_ROLE_PATTERN,
} from '../constants/watchdog-admin-settings.constants.js';
import { WatchdogHttpError } from '../types/http-route.types.js';
import type { WatchdogModelRef } from '../types/watchdog-model-ref.type.js';

/**
 * This service has no Zod dependency (not NestJS, nothing pulls it in), so
 * validation here is plain functions instead of a schema library — the error
 * shape (`VALIDATION_FAILED`, field-grouped `details.fieldErrors`) still
 * mirrors the `ZodValidationPipe` convention used by Nest services, so an API
 * consumer sees the same error contract everywhere.
 */

function fail(fieldErrors: Record<string, string>): never {
  throw new WatchdogHttpError(400, 'VALIDATION_FAILED', 'Request body failed validation', {
    fieldErrors,
  });
}

export function validateWatchdogRoleParam(role: string): string {
  if (
    role.length < WATCHDOG_MODEL_ROLE_MIN_LENGTH ||
    role.length > WATCHDOG_MODEL_ROLE_MAX_LENGTH ||
    !WATCHDOG_MODEL_ROLE_PATTERN.test(role)
  ) {
    fail({ role: 'must be 2-64 lowercase letters/digits separated by single hyphens' });
  }
  return role;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateModelRef(
  value: unknown,
  fieldErrors: Record<string, string>,
  prefix: string,
): WatchdogModelRef | undefined {
  if (!isPlainObject(value)) {
    // `prefix` is a caller-supplied field-path label ("primary" / "fallbacks[0]"), written only
    // into the error details, never used to read anything back out.
    // eslint-disable-next-line security/detect-object-injection
    fieldErrors[prefix] = 'must be an object with connector and model';
    return undefined;
  }
  const { connector, model } = value;
  let valid = true;
  if (
    typeof connector !== 'string' ||
    connector.length < WATCHDOG_CONNECTOR_MIN_LENGTH ||
    connector.length > WATCHDOG_CONNECTOR_MAX_LENGTH
  ) {
    fieldErrors[`${prefix}.connector`] =
      `must be a string of ${WATCHDOG_CONNECTOR_MIN_LENGTH}-${WATCHDOG_CONNECTOR_MAX_LENGTH} characters`;
    valid = false;
  }
  if (
    typeof model !== 'string' ||
    model.length < WATCHDOG_MODEL_MIN_LENGTH ||
    model.length > WATCHDOG_MODEL_MAX_LENGTH
  ) {
    fieldErrors[`${prefix}.model`] =
      `must be a string of ${WATCHDOG_MODEL_MIN_LENGTH}-${WATCHDOG_MODEL_MAX_LENGTH} characters`;
    valid = false;
  }
  if (!valid) {
    return undefined;
  }
  return { connector: connector as string, model: model as string };
}

export type WatchdogModelRoleConfigInput = {
  primary: WatchdogModelRef;
  fallbacks: WatchdogModelRef[];
};

/** Validates the PUT body for `/model-roles/:role`: `{ primary, fallbacks }`. */
export function validateWatchdogModelRoleConfigBody(body: unknown): WatchdogModelRoleConfigInput {
  const fieldErrors: Record<string, string> = {};

  if (!isPlainObject(body)) {
    fail({ body: 'must be a JSON object' });
  }

  const primary = validateModelRef(body.primary, fieldErrors, 'primary');

  let fallbacks: WatchdogModelRef[] = [];
  if (body.fallbacks === undefined) {
    fallbacks = [];
  } else if (!Array.isArray(body.fallbacks)) {
    fieldErrors['fallbacks'] = 'must be an array';
  } else if (body.fallbacks.length > WATCHDOG_MAX_FALLBACKS) {
    fieldErrors['fallbacks'] = `must have at most ${WATCHDOG_MAX_FALLBACKS} entries`;
  } else {
    const validated: WatchdogModelRef[] = [];
    for (const [index, entry] of body.fallbacks.entries()) {
      const ref = validateModelRef(entry, fieldErrors, `fallbacks[${index}]`);
      if (ref !== undefined) {
        validated.push(ref);
      }
    }
    fallbacks = validated;
  }

  if (Object.keys(fieldErrors).length > 0 || primary === undefined) {
    fail(fieldErrors);
  }

  return { primary, fallbacks };
}
