import {
  deleteWatchdogModelRole,
  getWatchdogModelRole,
  listWatchdogModelRoles,
  putWatchdogModelRole,
} from '../services/watchdog-model-role-config.service.js';
import { buildWatchdogHeartbeatInfo } from '../services/watchdog-heartbeat.service.js';
import {
  getWatchdogSettings,
  patchWatchdogSettings,
} from '../services/watchdog-settings.service.js';
import { validateWatchdogRoleParam } from '../validation/validate-watchdog-model-role-config-input.js';
import type { WatchdogRoute } from '../types/http-route.types.js';

const BASE_SEGMENTS = ['watchdog', 'admin'] as const;

/**
 * The admin-settings route table. Deliberately NOT mounted by any server
 * here — `src/main.ts` is owned by the skeleton, and this module is not a
 * watcher (it is never auto-discovered). Whatever future HTTP entrypoint
 * owns this service's single HTTP surface imports `WATCHDOG_ADMIN_SETTINGS_ROUTES`
 * (or `handleWatchdogAdminSettingsRequest`, see sibling file) and mounts it.
 */
export const WATCHDOG_ADMIN_SETTINGS_ROUTES: readonly WatchdogRoute[] = [
  {
    method: 'GET',
    segments: [...BASE_SEGMENTS, 'model-roles'],
    handler: async () => ({ status: 200, body: await listWatchdogModelRoles() }),
  },
  {
    method: 'GET',
    segments: [...BASE_SEGMENTS, 'model-roles', ':role'],
    handler: async (_request, context) => {
      const role = validateWatchdogRoleParam(context.params['role'] as string);
      return { status: 200, body: await getWatchdogModelRole(role) };
    },
  },
  {
    method: 'PUT',
    segments: [...BASE_SEGMENTS, 'model-roles', ':role'],
    handler: async (_request, context) => {
      const role = validateWatchdogRoleParam(context.params['role'] as string);
      const view = await putWatchdogModelRole(role, context.body, context.user.id);
      return { status: 200, body: view };
    },
  },
  {
    method: 'DELETE',
    segments: [...BASE_SEGMENTS, 'model-roles', ':role'],
    handler: async (_request, context) => {
      const role = validateWatchdogRoleParam(context.params['role'] as string);
      await deleteWatchdogModelRole(role);
      return { status: 204, body: undefined };
    },
  },
  {
    method: 'GET',
    segments: [...BASE_SEGMENTS, 'settings'],
    handler: async () => ({ status: 200, body: await getWatchdogSettings() }),
  },
  {
    method: 'PATCH',
    segments: [...BASE_SEGMENTS, 'settings'],
    handler: async (_request, context) => {
      const view = await patchWatchdogSettings(context.body, context.user.id);
      return { status: 200, body: view };
    },
  },
  {
    method: 'GET',
    segments: [...BASE_SEGMENTS, 'heartbeat'],
    handler: async (request) => ({ status: 200, body: buildWatchdogHeartbeatInfo(request) }),
  },
];
