import { WatchdogHttpError } from '../types/http-route.types.js';
import type { WatchdogSettingsUpdate } from '../types/watchdog-settings.types.js';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Validates the PATCH body for `/settings`: all fields optional, but typed when present. */
export function validateWatchdogSettingsUpdateBody(body: unknown): WatchdogSettingsUpdate {
  const fieldErrors: Record<string, string> = {};

  if (!isPlainObject(body)) {
    throw new WatchdogHttpError(400, 'VALIDATION_FAILED', 'Request body failed validation', {
      fieldErrors: { body: 'must be a JSON object' },
    });
  }

  const update: WatchdogSettingsUpdate = {};

  if (body.rowLevelFlaggingEnabled !== undefined) {
    if (typeof body.rowLevelFlaggingEnabled !== 'boolean') {
      fieldErrors['rowLevelFlaggingEnabled'] = 'must be a boolean';
    } else {
      update.rowLevelFlaggingEnabled = body.rowLevelFlaggingEnabled;
    }
  }

  if (body.autoActionEnabled !== undefined) {
    if (typeof body.autoActionEnabled !== 'boolean') {
      fieldErrors['autoActionEnabled'] = 'must be a boolean';
    } else {
      update.autoActionEnabled = body.autoActionEnabled;
    }
  }

  if (body.autoActionConfirmationPhrase !== undefined) {
    if (typeof body.autoActionConfirmationPhrase !== 'string') {
      fieldErrors['autoActionConfirmationPhrase'] = 'must be a string';
    } else {
      update.autoActionConfirmationPhrase = body.autoActionConfirmationPhrase;
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new WatchdogHttpError(400, 'VALIDATION_FAILED', 'Request body failed validation', {
      fieldErrors,
    });
  }

  return update;
}
