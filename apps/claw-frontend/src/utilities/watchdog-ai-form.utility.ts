import type { WatchdogAiForm, WatchdogAiSettings } from '@/types/watchdog-response.types';

/** Only what the admin chooses: the save refuses any other field. */
export function toWatchdogAiForm({ enabled, provider, model }: WatchdogAiSettings): WatchdogAiForm {
  return { enabled, provider, model };
}

/** Whether the model is offered is the server's check; an unlisted saved one can still be saved. */
export function isWatchdogAiFormValid(form: WatchdogAiForm): boolean {
  return form.provider !== '' && form.model !== '';
}
