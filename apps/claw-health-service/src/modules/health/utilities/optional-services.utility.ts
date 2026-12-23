import { type AlertEnv } from '../../../app/config/app-config.types';
import { OPTIONAL_SERVICE_ON_VALUES, OPTIONAL_SERVICES } from '../constants/health.constants';

/** Names of the optional services this host does not run. Unset or unrecognised means off. */
export function switchedOffServices(env: AlertEnv): string[] {
  return OPTIONAL_SERVICES.filter(({ variable }) => {
    const { [variable]: value = '' } = env;
    return !OPTIONAL_SERVICE_ON_VALUES.includes(value.trim().toLowerCase());
  }).map(({ name }) => name);
}
