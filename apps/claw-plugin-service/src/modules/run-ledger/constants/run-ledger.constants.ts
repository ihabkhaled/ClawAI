import { PluginSettingKey } from '../../../common/enums/plugin-setting-key.enum';

// invariant(wire): the admin settings the ledger reads (runLedger.*).
export const RUN_LEDGER_SETTING_KEYS: readonly PluginSettingKey[] = [
  PluginSettingKey.RUN_LEDGER_RETENTION_MINUTES,
  PluginSettingKey.RUN_LEDGER_WAIT_SECONDS,
  PluginSettingKey.RUN_LEDGER_STALE_SECONDS,
  PluginSettingKey.RUN_LEDGER_REPLAY_MAX_BYTES,
];

// invariant(wire): the settings are stored in minutes and seconds; the code works in milliseconds.
export const RUN_LEDGER_MS_PER_MINUTE = 60_000;
export const RUN_LEDGER_MS_PER_SECOND = 1000;

// invariant(wire): how often a call that must wait for the first call of its request looks at the claim again. The wait
// itself ends at the setting runLedger.waitSeconds.
export const RUN_LEDGER_POLL_MS = 250;

// invariant(math): a claim that loses a race re-reads the winner; each lost round means another call's row now exists, so a
// handful of rounds settles any real race, and past them the call is answered "not repeated" instead of looping.
export const RUN_LEDGER_MAX_ATTEMPTS = 6;

// invariant(wire): ids a chat-service call sends (a message id, a loop id); the same cap as every other id field.
export const RUN_ID_MAX = 120;
// invariant(wire): the largest call number one loop may send for one tool in a request; the invoke body schema refuses more.
export const RUN_ORDINAL_MAX = 1000;

/** What the model is told when a call is answered from the first call of the same request. */
export const RUN_REPLAY_NOTE =
  'This is the result of the same change made earlier in this same request. It was not made again. Do not repeat it.';
export const RUN_REPLAY_NO_RESULT_TEXT =
  'The same change was already made earlier in this same request, so it was not made again. Its result was not kept.';
export const RUN_UNKNOWN_TEXT =
  'The same change was started earlier in this same request and its result is not known (it may or may not have happened). It was not made again. Tell the user it may need checking on the platform, and do not repeat it.';
/** What the model is told when its own change was sent and the platform's answer does not show whether it happened. */
export const RUN_SENT_UNKNOWN_TEXT =
  'This change was sent to the platform, but what came back does not show whether it happened (it may or may not have). It was not repeated. Tell the user the result is not known and may need checking on the platform, and do not repeat it.';
export const RUN_IN_PROGRESS_TEXT =
  'The same change is still running for this same request, so it was not made again. Do not repeat it; tell the user it may still be finishing.';
