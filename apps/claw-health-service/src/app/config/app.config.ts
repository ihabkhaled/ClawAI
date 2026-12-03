import { alertEnvSchema } from './app-config.schema';
import { type AlertEnv } from './app-config.types';

/**
 * The environment the scanner alert reads (ADR-268). Parsed on first use and
 * never throws: health-service must keep answering `/health` on a host with no
 * mail or no Redis, so a missing value only switches that channel off.
 */
export class AppConfig {
  private static cached: AlertEnv | null = null;

  static get(): AlertEnv {
    AppConfig.cached ??= alertEnvSchema.parse(process.env);
    return AppConfig.cached;
  }

  /** Test seam: drops the parsed copy so a changed environment is read again. */
  static reset(): void {
    AppConfig.cached = null;
  }
}
