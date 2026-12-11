import { WATCHDOG_AUTO_ACTION_CONFIRMATION_PHRASE } from '../constants/watchdog-admin-settings.constants.js';
import {
  getOrCreateWatchdogSettings,
  updateWatchdogSettings,
} from '../repositories/watchdog-settings.repository.js';
import { validateWatchdogSettingsUpdateBody } from '../validation/validate-watchdog-settings-update.js';
import { WatchdogHttpError } from '../types/http-route.types.js';
import type { WatchdogSettingsDocument } from '../types/watchdog-settings-document.type.js';
import type { WatchdogSettingsView } from '../types/watchdog-settings.types.js';

function toView(document: WatchdogSettingsDocument): WatchdogSettingsView {
  return {
    rowLevelFlaggingEnabled: document.rowLevelFlaggingEnabled,
    autoActionEnabled: document.autoActionEnabled,
    autoActionConfirmedByUserId: document.autoActionConfirmedByUserId,
    autoActionConfirmedAt: document.autoActionConfirmedAt?.toISOString() ?? null,
    updatedByUserId: document.updatedByUserId,
    updatedAt: document.updatedAt.toISOString(),
  };
}

export async function getWatchdogSettings(): Promise<WatchdogSettingsView> {
  const document = await getOrCreateWatchdogSettings();
  return toView(document);
}

/**
 * Applies the PATCH body. Turning `autoActionEnabled` on (false -> true)
 * requires the caller to retype `WATCHDOG_AUTO_ACTION_CONFIRMATION_PHRASE`
 * exactly — this is a real production-risk decision (the auto-action
 * pathway can act on the live system without a human in the loop), never a
 * casual toggle. Turning it off, or any other field, needs no phrase.
 */
export async function patchWatchdogSettings(
  body: unknown,
  updatedByUserId: string,
): Promise<WatchdogSettingsView> {
  const update = validateWatchdogSettingsUpdateBody(body);
  const current = await getOrCreateWatchdogSettings();

  const patch: Partial<
    Pick<
      WatchdogSettingsDocument,
      | 'rowLevelFlaggingEnabled'
      | 'rowLevelFlaggingSetAt'
      | 'rowLevelFlaggingSetByUserId'
      | 'autoActionEnabled'
      | 'autoActionConfirmedByUserId'
      | 'autoActionConfirmedAt'
    >
  > = {};

  if (update.rowLevelFlaggingEnabled !== undefined) {
    patch.rowLevelFlaggingEnabled = update.rowLevelFlaggingEnabled;
    patch.rowLevelFlaggingSetAt = new Date();
    patch.rowLevelFlaggingSetByUserId = updatedByUserId;
  }

  if (update.autoActionEnabled !== undefined) {
    const turningOn = update.autoActionEnabled && !current.autoActionEnabled;
    if (turningOn) {
      if (update.autoActionConfirmationPhrase !== WATCHDOG_AUTO_ACTION_CONFIRMATION_PHRASE) {
        throw new WatchdogHttpError(
          400,
          'AUTO_ACTION_CONFIRMATION_REQUIRED',
          `Enabling auto-action requires autoActionConfirmationPhrase to exactly equal "${WATCHDOG_AUTO_ACTION_CONFIRMATION_PHRASE}"`,
        );
      }
      patch.autoActionConfirmedByUserId = updatedByUserId;
      patch.autoActionConfirmedAt = new Date();
    }
    patch.autoActionEnabled = update.autoActionEnabled;
    if (!update.autoActionEnabled) {
      patch.autoActionConfirmedByUserId = null;
      patch.autoActionConfirmedAt = null;
    }
  }

  const document = await updateWatchdogSettings(patch, updatedByUserId);
  return toView(document);
}
