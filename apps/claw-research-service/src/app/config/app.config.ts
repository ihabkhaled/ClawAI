import { assertInterServiceTokenNotPlaceholder } from '@claw/shared-utilities';
import { z } from 'zod';

import { ResearchRole } from '../../common/enums/research-role.enum';

const appConfigObjectSchema = z.object({
  NODE_ENV: z.string().optional(),
  // Which part of the service this process runs (`ResearchRole`). Unset is `all` outside production;
  // production requires `api` or `worker` (see the refinement below).
  RESEARCH_ROLE: z.nativeEnum(ResearchRole).optional(),
  RESEARCH_DATABASE_URL: z.string().min(1, 'RESEARCH_DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
  RABBITMQ_URL: z.string().min(1, 'RABBITMQ_URL is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  AUTH_SERVICE_URL: z.string().min(1).default('http://auth-service:4001'),
  CONNECTOR_SERVICE_URL: z.string().min(1).default('http://connector-service:4003'),
  // The RESEARCH_VALIDATION model an admin chose and its published price (ADR-252).
  ROUTING_SERVICE_URL: z.string().min(1).default('http://routing-service:4004'),
  // file-service owns transcription; research asks it to read media the user linked (ADR-251).
  FILE_SERVICE_URL: z.string().min(1).default('https://file-service:4006'),
  // chat-service writes the Deep research report; research asks it, before a page or API start, whether the user's
  // allowance and plan can pay for that report (rule 46).
  CHAT_SERVICE_URL: z.string().min(1).default('https://chat-service:4002'),
  // Shared secret for guarded `/api/v1/internal/*` endpoints on sibling
  // services. Required by EntitlementsModule.forRoot because the PAYG credit
  // routes are guarded, unlike the older @Public() internal/quota ones: a
  // missing token comes back 401, the meter cannot tell that from an outage,
  // and every paid model is refused while the wallet sits full.
  INTER_SERVICE_AUTH_TOKEN: z
    .string()
    .min(32, 'INTER_SERVICE_AUTH_TOKEN must be at least 32 chars')
    .default('change-me-inter-service-token-32-chars-min'),
  ENCRYPTION_KEY: z
    .string()
    .length(64, 'ENCRYPTION_KEY must be a 64-character hex string')
    .regex(/^[\da-fA-F]+$/, 'ENCRYPTION_KEY must be valid hex'),
  RESEARCH_PORT: z.coerce.number().int().positive().default(4016),
  // Comma-separated domain policy lists applied globally to fetch/search.
  // Each entry is either an exact host ("github.com") or a wildcard suffix
  // ("*.github.com"). Leave empty for permissive (default).
  RESEARCH_DOMAIN_ALLOWLIST: z
    .string()
    .optional()
    .default('')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0),
    ),
  RESEARCH_DOMAIN_BLOCKLIST: z
    .string()
    .optional()
    .default('')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0),
    ),
  // Whether FetchService may fall back to HeadlessFetchAdapter (a real
  // Chromium, via Playwright) when a plain fetch's extracted text looks
  // client-side-rendered. Defaults on; the escape hatch exists for a
  // deployment that cannot carry the browser's image size or resource cost,
  // not because the fallback is unsafe — every request a rendered page
  // makes still goes through the same anti-SSRF check as a plain fetch.
  RESEARCH_HEADLESS_RENDER_ENABLED: z
    .string()
    .default('true')
    .transform((value) => value.toLowerCase() === 'true'),
  // Bearer token for the Crawl4AI sidecar (ADR-121, compose profile
  // `crawl4ai`). The SAME value is passed to the crawl4ai container: from
  // 0.9.2 on, Crawl4AI binds 0.0.0.0 and requires `Authorization: Bearer`
  // only when CRAWL4AI_API_TOKEN is set — without it the server listens on
  // the container's own loopback and every call is ECONNREFUSED. A secret,
  // so env is correct (rule 15). Blank means unset: the CRAWL4AI tier then
  // reports itself unavailable and the chain skips it.
  CRAWL4AI_API_TOKEN: z
    .string()
    .optional()
    .transform((value) => {
      const trimmed = value?.trim() ?? '';
      return trimmed.length > 0 ? trimmed : undefined;
    }),
  // Key for the Marginalia small-web search API (header API-Key). A secret, so env (rule 15). Blank means unset:
  // the source is then skipped quietly. Free keys are non-commercial only; a commercial service needs a commercial one.
  MARGINALIA_API_KEY: z
    .string()
    .optional()
    .transform((value) => {
      const trimmed = value?.trim() ?? '';
      return trimmed.length > 0 ? trimmed : undefined;
    }),
});

const appConfigSchema = appConfigObjectSchema.transform((config, ctx) => {
  const production = config.NODE_ENV === 'production';
  if (
    production &&
    (config.RESEARCH_ROLE === undefined || config.RESEARCH_ROLE === ResearchRole.ALL)
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['RESEARCH_ROLE'],
      message:
        'RESEARCH_ROLE must be api or worker in production (all would run jobs beside the worker container)',
    });
    return z.NEVER;
  }
  return { ...config, RESEARCH_ROLE: config.RESEARCH_ROLE ?? ResearchRole.ALL };
});

export type AppConfigType = z.infer<typeof appConfigSchema>;

let cachedConfig: AppConfigType | undefined;

export class AppConfig {
  static validate(): AppConfigType {
    const result = appConfigSchema.safeParse(process.env);
    if (!result.success) {
      const formatted = result.error.issues
        .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
        .join('\n');
      throw new Error(`Invalid environment configuration:\n${formatted}`);
    }
    assertInterServiceTokenNotPlaceholder(
      result.data.INTER_SERVICE_AUTH_TOKEN,
      process.env.NODE_ENV,
    );
    cachedConfig = result.data;
    return cachedConfig;
  }

  static get(): AppConfigType {
    return cachedConfig ?? AppConfig.validate();
  }
}
