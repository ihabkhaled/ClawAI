import { DeviceScope } from '../enums';

export const DEFAULT_CONNECT_SCOPES: DeviceScope[] = [
  DeviceScope.SESSIONS_READ,
  DeviceScope.SHELL_EXEC,
];

export const AVAILABLE_CONNECT_SCOPES: DeviceScope[] = [
  DeviceScope.SESSIONS_READ,
  DeviceScope.SHELL_EXEC,
];

/** The shape of a device sign-in code (`ABCD-EFGH`), the same pattern agent-service enforces on approve and deny. */
export const DEVICE_USER_CODE_PATTERN = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/u;
