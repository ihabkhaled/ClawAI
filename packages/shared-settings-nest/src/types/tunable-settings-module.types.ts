import type { InjectionToken, ModuleMetadata, Type } from '@nestjs/common';
import type { SettingActor, SettingsRegistry } from '@claw/shared-settings';

import type { TunableSettingsCaller, TunableSettingsFailure } from './tunable-settings.types';

/**
 * Decides what the signed-in caller may do. REQUIRED, with no default: payment, routing and chat build the
 * actor from the token (an ADMIN holds both settings permissions), auth reads its real role matrix. A shared
 * default would quietly hand one of them the other's rule.
 */
export type TunableSettingsActorResolver = {
  resolve(caller: TunableSettingsCaller): Promise<SettingActor>;
};

/** The service's own metrics class: it owns `GET /api/v1/metrics` and lets a module add a section to it. */
export type TunableSettingsMetricsRegistrar = {
  registerSection(render: () => string): void;
};

/** Where the audit line goes. The default publishes to the server-logs pipeline over RabbitMQ. */
export type TunableSettingsAuditPublisher = {
  publish(entry: TunableSettingsAuditLine): void;
};

/** One audit line, ready to publish: the message, the action and the metadata of the structured log. */
export type TunableSettingsAuditLine = {
  message: string;
  action: string;
  actorUserId: string;
  metadata: Record<string, unknown>;
};

/**
 * The parts of the admin controller that differ per service. The route prefix is a decorator argument, so the
 * controller is a class made per service by `createAdminTunableSettingsController` (see ADR-300).
 */
export type TunableSettingsControllerOptions = {
  /** `admin/tunable-settings` (auth), `admin/billing/tunable-settings` (payment). No leading slash. */
  routePrefix: string;
  /** On the class: the role guard (`Roles(UserRole.ADMIN)`) and anything else every route needs. */
  classDecorators: readonly ClassDecorator[];
  /** On `list` and `history`: `RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)`. */
  readDecorators: readonly MethodDecorator[];
  /** On `update` and `reset`: `RequirePermissions(Permission.ADMIN_SETTINGS_MANAGE)`. */
  writeDecorators: readonly MethodDecorator[];
  /** The service's own `CurrentUser` parameter decorator. */
  currentUser: () => ParameterDecorator;
};

export type TunableSettingsModuleOptions = {
  /** The service's registry; its scope is the scope of every key and of the page `/admin/settings/<scope>`. */
  registry: SettingsRegistry;
  /** Modules the actor resolver or the metrics registrar need (`RolesModule`, `PaymentMetricsModule`). */
  imports?: NonNullable<ModuleMetadata['imports']>;
  /** The token of the service's Prisma client (usually its `PrismaService` class). */
  prisma: InjectionToken;
  actorResolver: Type<TunableSettingsActorResolver>;
  /** Builds the service's own `BusinessException`, so its error shape and filter keep working. */
  createException: (failure: TunableSettingsFailure) => Error;
  metrics: {
    /** `claw_payment`: series become `claw_payment_settings_*`. */
    prefix: string;
    registrar: InjectionToken;
  };
  audit: {
    /** The `serviceName` of the audit line, for example `payment-service`. */
    serviceName: string;
    /** Replaces the RabbitMQ publisher; a test or a service without RabbitMQ passes its own. */
    publisher?: Type<TunableSettingsAuditPublisher>;
  };
  controller: TunableSettingsControllerOptions;
};
