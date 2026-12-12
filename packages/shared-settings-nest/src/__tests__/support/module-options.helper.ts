import {
  createParamDecorator,
  type ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import type { SettingActor } from '@claw/shared-settings';

import type {
  TunableSettingsActorResolver,
  TunableSettingsAuditLine,
  TunableSettingsAuditPublisher,
  TunableSettingsModuleOptions,
} from '../../types/tunable-settings-module.types';
import type { TunableSettingsCaller } from '../../types/tunable-settings.types';
import { demoRegistry } from './demo-registry.helper';

/** The decorators a service passes, as plain `SetMetadata` so a spec can read them back. */
export const READ_PERMISSION_KEY = 'perm.read';
export const WRITE_PERMISSION_KEY = 'perm.write';
export const CLASS_ROLE_KEY = 'role';

/** The service's own `CurrentUser`: the verified user the auth guard put on the request. */
export const CurrentTestUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): TunableSettingsCaller =>
    context.switchToHttp().getRequest<{ user: TunableSettingsCaller }>().user,
);

export class TestFailure extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly details: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** Every admin holds both permissions, as payment, routing and chat decide. */
@Injectable()
export class AdminActorResolver implements TunableSettingsActorResolver {
  async resolve(caller: TunableSettingsCaller): Promise<SettingActor> {
    return { id: caller.id, canEdit: caller.role === 'admin', permissions: [] };
  }
}

@Injectable()
export class CapturingAuditPublisher implements TunableSettingsAuditPublisher {
  static lines: TunableSettingsAuditLine[] = [];

  publish(entry: TunableSettingsAuditLine): void {
    CapturingAuditPublisher.lines.push(entry);
  }
}

/** A complete registration of the module with the demo registry; a spec overrides what it tests. */
export function buildOptions(
  overrides: Partial<TunableSettingsModuleOptions> = {},
): TunableSettingsModuleOptions {
  return {
    registry: demoRegistry,
    prisma: 'TEST_PRISMA',
    actorResolver: AdminActorResolver,
    createException: (failure) =>
      new TestFailure(failure.message, failure.code, failure.status, failure.details),
    metrics: { prefix: 'claw_demo', registrar: 'TEST_REGISTRAR' },
    audit: { serviceName: 'demo-service', publisher: CapturingAuditPublisher },
    controller: {
      routePrefix: 'admin/demo/tunable-settings',
      classDecorators: [SetMetadata(CLASS_ROLE_KEY, 'admin')],
      readDecorators: [SetMetadata(READ_PERMISSION_KEY, 'ADMIN_SYSTEM_VIEW')],
      writeDecorators: [SetMetadata(WRITE_PERMISSION_KEY, 'ADMIN_SETTINGS_MANAGE')],
      currentUser: () => CurrentTestUser(),
    },
    ...overrides,
  };
}
