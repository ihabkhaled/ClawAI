import {
  PLATFORM_CHANGE_SPENT_CODES,
  PLUGIN_UNKNOWN_EFFECT_CODES,
} from '../constants/plugin-tools.constants';
import { PluginInvokeStatus } from '../enums/plugin-invoke-status.enum';
import type { PluginCallRecord } from '../types/plugin-tools.types';

/**
 * Whether the server's own tool records leave room for a change on a connected platform: a call that is not a READ
 * and either succeeded, has an effect nobody knows, or was already made for this same request. Decided from records
 * only, never from the answer's words, so it holds in every language.
 */
export function platformChangeMayHaveRun(records: readonly PluginCallRecord[]): boolean {
  return records.some(
    (record) =>
      record.riskLevel !== 'READ' &&
      (record.status === PluginInvokeStatus.OK ||
        PLUGIN_UNKNOWN_EFFECT_CODES.has(record.errorCode ?? '') ||
        PLATFORM_CHANGE_SPENT_CODES.has(record.errorCode ?? '')),
  );
}

/**
 * Whether a read of a connected app failed and no call of the same tool in a later round read it: the answer lacks
 * that data. A call beside it in the same round asked for something else, so it does not make up for it.
 */
export function platformReadFailed(records: readonly PluginCallRecord[]): boolean {
  return records.some(
    (record) =>
      record.riskLevel === 'READ' &&
      record.status !== PluginInvokeStatus.OK &&
      !records.some(
        (later) =>
          later.round > record.round &&
          later.status === PluginInvokeStatus.OK &&
          later.pluginSlug === record.pluginSlug &&
          later.toolName === record.toolName,
      ),
  );
}
