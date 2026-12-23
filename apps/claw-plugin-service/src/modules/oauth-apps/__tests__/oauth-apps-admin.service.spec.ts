import {
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { OAuthAppErrorCode } from '../../../common/enums/oauth-app-error-code.enum';
import { OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { putOAuthAppBodySchema } from '../dto/oauth-app.dto';
import { OAuthAppResolverManager } from '../managers/oauth-app-resolver.manager';
import { OAuthAppsAdminService } from '../services/oauth-apps-admin.service';
import { ADMIN, APP_SECRET, MemoryApps } from './oauth-apps-fixtures';

function build() {
  const apps = new MemoryApps();
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const crypto = new CredentialCryptoManager();
  const service = new OAuthAppsAdminService(apps as never, crypto, audit as never);
  const resolver = new OAuthAppResolverManager(apps as never, crypto);
  return { service, apps, audit, resolver };
}

const body = (extra: Record<string, unknown> = {}) =>
  putOAuthAppBodySchema.parse({
    clientId: 'google-client-id.apps.example.com',
    clientSecret: APP_SECRET,
    slugs: ['google-drive', 'gmail'],
    ...extra,
  });

describe('OAuthAppsAdminService', () => {
  beforeEach(() => {
    vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
    vi.stubEnv('PLUGIN_DATABASE_URL', 'postgresql://localhost:5432/claw_plugin');
    vi.stubEnv('AUTH_SERVICE_URL', 'https://auth-service:4001');
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 'x'.repeat(32));
    vi.stubEnv('PLUGIN_ENCRYPTION_KEY', 'd4'.repeat(32));
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('seals the secret, lists only hasSecret and never returns the secret', async () => {
    const { service, apps } = build();

    const saved = await service.put(ADMIN, 'google', body());
    const listed = await service.list();

    expect(saved.hasSecret).toBe(true);
    expect(JSON.stringify(saved)).not.toContain(APP_SECRET);
    expect(JSON.stringify(listed)).not.toContain(APP_SECRET);
    expect(listed[0]).toMatchObject({ name: 'google', slugs: ['google-drive', 'gmail'] });
    expect(apps.rows.get('google')?.secretCiphertext).not.toContain(APP_SECRET);
  });

  it('puts the secret in no audit row and no log line', async () => {
    const { service, audit } = build();
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'error').mockImplementation(
      (message) => void lines.push(String(message)),
    );

    await service.put(ADMIN, 'google', body());
    await service.remove(ADMIN, 'google');

    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(APP_SECRET);
    expect(JSON.stringify(audit.record.mock.calls)).toContain('secretChanged');
    expect(lines.join('\n')).not.toContain(APP_SECRET);
  });

  it('keeps the stored secret when an edit sends none, and replaces it when one is sent', async () => {
    const { service, apps, resolver } = build();
    await service.put(ADMIN, 'google', body());
    const sealedBefore = apps.rows.get('google')?.secretCiphertext;

    await service.put(ADMIN, 'google', body({ clientSecret: undefined, clientId: 'new-id' }));
    expect(apps.rows.get('google')?.secretCiphertext).toBe(sealedBefore);
    expect((await resolver.forSlug('gmail'))?.clientSecret).toBe(APP_SECRET);

    await service.put(ADMIN, 'google', body({ clientSecret: 'second-NOT-REAL-secret' }));
    expect((await resolver.forSlug('gmail'))?.clientSecret).toBe('second-NOT-REAL-secret');
  });

  it('can remove the secret on request', async () => {
    const { service } = build();
    await service.put(ADMIN, 'vendor', body({ tokenAuthMethod: OAuthTokenAuthMethod.NONE }));

    const saved = await service.put(
      ADMIN,
      'vendor',
      body({
        clientSecret: undefined,
        tokenAuthMethod: OAuthTokenAuthMethod.NONE,
        clearSecret: true,
      }),
    );

    expect(saved.hasSecret).toBe(false);
  });

  it('refuses a secret method with no secret stored or sent', async () => {
    const { service } = build();

    await expect(
      service.put(ADMIN, 'google', body({ clientSecret: undefined })),
    ).rejects.toMatchObject({ response: { errorCode: OAuthAppErrorCode.SECRET_REQUIRED } });
    await expect(
      service.put(ADMIN, 'google', body({ clientSecret: undefined })),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('serves several slugs from one app and refuses a slug another app already has', async () => {
    const { service, resolver } = build();
    await service.put(ADMIN, 'google', body());

    expect((await resolver.forSlug('gmail'))?.name).toBe('google');
    expect((await resolver.forSlug('google-drive'))?.name).toBe('google');
    expect(await resolver.forSlug('github')).toBeNull();
    await expect(service.put(ADMIN, 'other', body({ slugs: ['gmail'] }))).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('refuses an address that points inside, in any of the three fields', async () => {
    const { service } = build();

    for (const field of ['authorizeUrl', 'tokenUrl', 'revocationUrl']) {
      await expect(
        service.put(ADMIN, 'vendor', body({ [field]: 'https://169.254.169.254/token' })),
      ).rejects.toMatchObject({ response: { errorCode: OAuthAppErrorCode.URL_BLOCKED } });
    }
  });

  it('answers 404 when deleting an app that is not there', async () => {
    const { service } = build();

    await expect(service.remove(ADMIN, 'ghost')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reads an app whose secret no longer opens as no app, without logging the secret', async () => {
    const { service, apps, resolver } = build();
    await service.put(ADMIN, 'google', body());
    const row = apps.rows.get('google');
    if (row !== undefined) row.secretCiphertext = 'AAAA-not-a-real-ciphertext';
    const warnings: string[] = [];
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(
      (message) => void warnings.push(String(message)),
    );

    expect(await resolver.forSlug('gmail')).toBeNull();
    expect(warnings.join(' ')).not.toContain(APP_SECRET);
  });

  it('lists the slugs that have an app', async () => {
    const { service, resolver } = build();
    await service.put(ADMIN, 'google', body());

    expect(await resolver.boundSlugs()).toEqual(['gmail', 'google-drive']);
  });
});

describe('putOAuthAppBodySchema', () => {
  const valid = { clientId: 'abc', clientSecret: APP_SECRET };

  it('refuses a reserved authorize parameter and a long list', () => {
    expect(
      putOAuthAppBodySchema.safeParse({ ...valid, extraAuthorizeParams: { state: 'x' } }).success,
    ).toBe(false);
    expect(
      putOAuthAppBodySchema.safeParse({ ...valid, extraAuthorizeParams: { redirect_uri: 'x' } })
        .success,
    ).toBe(false);
    const many = Object.fromEntries(Array.from({ length: 11 }, (_v, i) => [`p${String(i)}`, 'v']));
    expect(putOAuthAppBodySchema.safeParse({ ...valid, extraAuthorizeParams: many }).success).toBe(
      false,
    );
  });

  it('accepts the Google offline parameters and the three token methods', () => {
    const google = putOAuthAppBodySchema.safeParse({
      ...valid,
      extraAuthorizeParams: { access_type: 'offline', prompt: 'consent' },
    });

    expect(google.success).toBe(true);
    for (const tokenAuthMethod of Object.values(OAuthTokenAuthMethod)) {
      expect(putOAuthAppBodySchema.safeParse({ ...valid, tokenAuthMethod }).success).toBe(true);
    }
    expect(
      putOAuthAppBodySchema.safeParse({ ...valid, tokenAuthMethod: 'private_key_jwt' }).success,
    ).toBe(false);
  });

  it('does not quote the secret in a validation message', () => {
    const result = putOAuthAppBodySchema.safeParse({
      ...valid,
      clientSecret: 'x'.repeat(2000),
      scopeSeparator: 'x',
    });

    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).not.toContain('xxxxxxxxxx');
  });

  it('answers a bad request through the real pipe without echoing the secret that came with it', () => {
    const pipe = new ZodValidationPipe(putOAuthAppBodySchema);

    let thrown: unknown;
    try {
      pipe.transform(
        { ...valid, tokenAuthMethod: 'private_key_jwt', usePkce: 'maybe' },
        { type: 'body' },
      );
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(BadRequestException);
    expect(JSON.stringify((thrown as BadRequestException).getResponse())).not.toContain(APP_SECRET);
  });

  it('refuses unknown fields, so a typo cannot silently drop a setting', () => {
    expect(putOAuthAppBodySchema.safeParse({ ...valid, clientSecrets: 'x' }).success).toBe(false);
  });
});
