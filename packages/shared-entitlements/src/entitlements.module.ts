import {
  type DynamicModule,
  Global,
  type InjectionToken,
  Module,
  type ModuleMetadata,
  type Provider,
} from '@nestjs/common';
import { EntitlementsAdapter } from './entitlements-adapter';
import type { PaygFinalizeRetryOptions } from './payg-finalize-retry.types';
import { PaygMeter } from './payg-meter';
import { ENTITLEMENTS_ADAPTER } from './entitlements.tokens';
import { PermissionGuard } from './permission.guard';

export type EntitlementsModuleOptions = {
  authServiceUrl: string;
  /** `INTER_SERVICE_AUTH_TOKEN`. Required by the guarded PAYG credit routes. */
  interServiceToken: string;
  timeoutMs?: number;
} & PaygFinalizeRetryOptions;

/** `forRoot` for options that need the service's own providers, e.g. the settings reader for the settle-retry numbers. */
export type EntitlementsModuleAsyncOptions = {
  imports?: ModuleMetadata['imports'];
  inject?: InjectionToken[];
  useFactory: (...dependencies: never[]) => EntitlementsModuleOptions;
};

// Global module that provides a singleton EntitlementsAdapter (pointed at the
// auth-service) and the PermissionGuard. Import once per service via
// `EntitlementsModule.forRoot({ authServiceUrl })`, then either register
// PermissionGuard as an APP_GUARD or apply it with @UseGuards on admin
// controllers. @RequirePermissions(...) declares what each route needs.
@Global()
@Module({})
export class EntitlementsModule {
  static forRoot(options: EntitlementsModuleOptions): DynamicModule {
    return EntitlementsModule.build({ useFactory: () => options });
  }

  static forRootAsync(options: EntitlementsModuleAsyncOptions): DynamicModule {
    return EntitlementsModule.build(options);
  }

  private static build(source: EntitlementsModuleAsyncOptions): DynamicModule {
    // The module's option is `interServiceToken`; the adapter's is
    // `serviceToken`. Passing `options` straight through compiled (the adapter's
    // field is optional) and silently dropped the token, so every
    // PermissionGuard lookup reached auth-service with no Authorization header,
    // got 401 (TD-035) and failed closed as a 503 for every non-admin user.
    // Map the fields explicitly.
    const adapterProvider: Provider = {
      provide: ENTITLEMENTS_ADAPTER,
      inject: source.inject ?? [],
      useFactory: (...dependencies: never[]): EntitlementsAdapter => {
        const options = source.useFactory(...dependencies);
        return new EntitlementsAdapter({
          authServiceUrl: options.authServiceUrl,
          serviceToken: options.interServiceToken,
          ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
        });
      },
    };
    // Provided by CLASS token, not a symbol: every consumer injects it as
    // `private readonly payg: PaygMeter`, and an @Optional() injection against a
    // symbol token would silently resolve to undefined and skip metering
    // everywhere without a single error.
    const paygProvider: Provider = {
      provide: PaygMeter,
      inject: source.inject ?? [],
      useFactory: (...dependencies: never[]): PaygMeter =>
        new PaygMeter(source.useFactory(...dependencies)),
    };
    return {
      module: EntitlementsModule,
      imports: source.imports ?? [],
      providers: [adapterProvider, paygProvider, PermissionGuard],
      exports: [ENTITLEMENTS_ADAPTER, PaygMeter, PermissionGuard],
    };
  }
}
