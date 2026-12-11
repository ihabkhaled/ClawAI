import {
  WATCHDOG_AI_MAX_OUTPUT_TOKENS,
  WATCHDOG_AI_MAX_PROMPT_TOKENS,
} from '@/constants/watchdog-response.constants';
import type { WatchdogAiForm, WatchdogAiSettings } from '@/types/watchdog-response.types';

export function toWatchdogAiForm(settings: WatchdogAiSettings): WatchdogAiForm {
  return {
    enabled: settings.enabled,
    provider: settings.provider,
    model: settings.model,
    dailyCapUsd: String(settings.dailyCapUsd),
    inputUsdPerMillion: String(settings.inputUsdPerMillion),
    outputUsdPerMillion: String(settings.outputUsdPerMillion),
  };
}

function inRange(text: string, max: number): boolean {
  const value = Number(text);
  return text.trim() !== '' && value >= 0.01 && value <= max;
}

/**
 * The smallest daily limit that fits one analysis, when the form is switched on with a limit under
 * it; null when there is nothing to say. Under it nothing would ever be analysed.
 */
export function watchdogAiMissingCapUsd(form: WatchdogAiForm): number | null {
  const pricesReadable =
    inRange(form.inputUsdPerMillion, 200) && inRange(form.outputUsdPerMillion, 200);
  if (!form.enabled || !inRange(form.dailyCapUsd, 20) || !pricesReadable) {
    return null;
  }
  const microUsd =
    WATCHDOG_AI_MAX_PROMPT_TOKENS * Number(form.inputUsdPerMillion) +
    WATCHDOG_AI_MAX_OUTPUT_TOKENS * Number(form.outputUsdPerMillion);
  const min = Math.ceil(microUsd / 10_000) / 100;
  return Number(form.dailyCapUsd) < min ? min : null;
}

/** The same limits the service enforces, so Save is only offered for what it will accept. */
export function isWatchdogAiFormValid(form: WatchdogAiForm): boolean {
  return (
    /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/u.test(form.model) &&
    inRange(form.dailyCapUsd, 20) &&
    inRange(form.inputUsdPerMillion, 200) &&
    inRange(form.outputUsdPerMillion, 200) &&
    watchdogAiMissingCapUsd(form) === null
  );
}

export function toWatchdogAiSettings(form: WatchdogAiForm): WatchdogAiSettings {
  return {
    enabled: form.enabled,
    provider: form.provider,
    model: form.model,
    dailyCapUsd: Number(form.dailyCapUsd),
    inputUsdPerMillion: Number(form.inputUsdPerMillion),
    outputUsdPerMillion: Number(form.outputUsdPerMillion),
  };
}
