# @claw/shared-settings-nest

The NestJS half of the admin-tunable settings registry ([rule 76](../../rules/76-business-and-operational-numbers-are-registry-settings.md),
[ADR-295](../../docs/13-adr/adr-295-business-and-operational-numbers-are-registry-settings.md),
[ADR-300](../../docs/13-adr/adr-300-shared-tunable-settings-nest-module.md)). `@claw/shared-settings` holds the rules (definitions, bounds,
cached reader, the edit helpers) and is pure TypeScript; this package is the Nest wiring every service used to copy: the seeder, the Prisma
repository, the audited admin service, the metrics series and the admin controller. A service registers it once and adds its own registry,
two tables and a migration. No new process, no runtime call between services.

Depends on `@claw/shared-settings`, `@claw/shared-rabbitmq` (the default audit publisher), `@claw/shared-types`, `@claw/shared-utilities` and
`zod`. `@nestjs/common` is a **peer** dependency: the service's own copy is used, nothing Nest is bundled.

## Register

One wrapper module per service (`modules/tunable-settings/tunable-settings.module.ts`). Other modules import the wrapper and inject
`CachedSettingsReader` by class.

```ts
@Module({
  imports: [
    TunableSettingsModule.register({
      registry: paymentSettingsRegistry, // its scope is the scope of every key
      imports: [PaymentMetricsModule], // what the resolver or the registrar need
      prisma: PrismaService, // the token of the service's own Prisma client
      actorResolver: PaymentSettingsActorResolver, // REQUIRED: who may do what (no shared default)
      createException: (failure) =>
        new BusinessException(failure.message, failure.code, failure.status, failure.details),
      metrics: { prefix: 'claw_payment', registrar: PaymentMetricsService }, // claw_payment_settings_*
      audit: { serviceName: 'payment-service' },
      controller: {
        routePrefix: 'admin/billing/tunable-settings',
        classDecorators: [Roles(UserRole.ADMIN)],
        readDecorators: [RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)],
        writeDecorators: [RequirePermissions(Permission.ADMIN_SETTINGS_MANAGE)],
        currentUser: () => CurrentUser(),
      },
    }),
  ],
  exports: [TunableSettingsModule], // re-export the module, not the provider: Nest only re-exports modules
})
export class PaymentTunableSettingsModule {}
```

## What it does

- **Boot.** The seeder inserts every missing default with `INSERT ... ON CONFLICT DO NOTHING` (never an upsert, never an overwrite), reports
  drift, then loads the cached reader. A database error at boot is logged and the registry defaults are served.
- **Reader.** One `CachedSettingsReader` per process, loaded by one bulk query, exported by the module.
- **Admin API.** `GET /`, `GET /:key/history`, `PUT /:key`, `DELETE /:key` under the service's route prefix. The prefix is a decorator
  argument, so the controller is a class made per service by `createAdminTunableSettingsController`; its role guard, permission decorators and
  `CurrentUser` decorator are the service's own.
- **Audit.** The audit line (`settings.changed`) and the change metric are built from the history row **this request wrote** in its own
  transaction (`HistoryRecordingStore`), only when a row was written: a reset of a key with no row, or an update to the stored value, audits
  nothing. A later read of the history table is never used.
- **Version.** A key that was reset comes back above every version its history held; a stale page is a 409 with `currentVersion`; an
  out-of-bounds value is a 400 with `min` and `max` and is never clamped.
- **Metrics.** `<prefix>_settings_invalid_total`, `_invalid_keys`, `_load_failures_total`, `_stale_seconds`, `_changes_total`, `_loaded_info`,
  `_loaded_rows`, `_loaded_max_version`, `_loaded_timestamp_seconds`, added to the service's scrape through `registrar.registerSection`. The
  only labels are a registry key, a danger level and the table fingerprint.

## Extension points (all parameters)

| Option                                 | Why it is a parameter                                                                                                   |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `registry`                             | each service owns its keys                                                                                              |
| `prisma`                               | the service's generated client; only the structural `TunableSettingsPrismaClient` is required (`orm` and `transaction`) |
| `actorResolver`                        | auth reads its real role matrix; the others build the actor from the token                                              |
| `createException`                      | the service's own `BusinessException` shape and filter keep working                                                     |
| `metrics.prefix`, `metrics.registrar`  | `claw_<service>_settings_*` names and the service's own `/metrics` class                                                |
| `audit.serviceName`, `audit.publisher` | the `serviceName` of the audit line; the default publisher is the RabbitMQ structured log                               |
| `controller.*`                         | route prefix, role guard, read and write permission decorators, `CurrentUser`                                           |
| `imports`                              | modules the resolver or the registrar need                                                                              |

The two tables are the contract: `tunable_settings` and `tunable_setting_history` with the columns in
[ADR-300](../../docs/13-adr/adr-300-shared-tunable-settings-nest-module.md). A service that links the history to its users adds its own foreign
key in its own migration; the package never needs it.
