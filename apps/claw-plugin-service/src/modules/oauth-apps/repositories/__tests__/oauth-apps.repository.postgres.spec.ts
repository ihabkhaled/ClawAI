import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OAuthTokenAuthMethod } from '../../../../common/enums/oauth-token-auth-method.enum';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/plugin-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type OAuthAppWrite } from '../../types/oauth-app.types';
import { OAuthAppsRepository } from '../oauth-apps.repository';

describe.skipIf(!specDatabaseUrl)('OAuthAppsRepository on PostgreSQL', () => {
  let close: () => Promise<void>;
  let repository: OAuthAppsRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    close = database.close;
    repository = new OAuthAppsRepository(database.prisma);
  });

  afterAll(async () => close());

  const app = (name: string, slugs: string[]): OAuthAppWrite => ({
    name,
    clientId: 'client',
    secretCiphertext: 'sealed',
    keyVersion: 2,
    tokenAuthMethod: OAuthTokenAuthMethod.CLIENT_SECRET_BASIC,
    scopeSeparator: ',',
    extraAuthorizeParams: { prompt: 'consent' },
    usePkce: false,
    authorizeUrl: 'https://p.example/authorize',
    tokenUrl: 'https://p.example/token',
    revocationUrl: null,
    slugs,
    actorId: 'admin',
  });

  it('saves an app with its slugs and finds it by name and by slug', async () => {
    const name = uid('app');
    const [first, second] = [uid('a'), uid('b')];

    const saved = await repository.save(app(name, [second, first]));

    expect(saved).toMatchObject({
      kind: 'SAVED',
      created: true,
      record: { name, slugs: [first, second], extraAuthorizeParams: { prompt: 'consent' } },
    });
    expect((await repository.findByName(name))?.secretCiphertext).toBe('sealed');
    expect(await repository.findBySlug(second)).toMatchObject({ name, keyVersion: 2 });
    expect(await repository.findByName(uid('app'))).toBeNull();
    expect(await repository.findBySlug(uid('s'))).toBeNull();
    expect((await repository.list()).map((row) => row.name)).toContain(name);
    expect(await repository.boundSlugs()).toEqual(expect.arrayContaining([first, second]));
  });

  it('replaces the slugs, keeps the secret when none is sent and removes it on null', async () => {
    const name = uid('app');
    const [kept, dropped, added] = [uid('k'), uid('d'), uid('n')];
    await repository.save(app(name, [kept, dropped]));

    const updated = await repository.save({
      ...app(name, [kept, added]),
      clientId: 'client-2',
      secretCiphertext: undefined,
      keyVersion: 9,
    });

    expect(updated).toMatchObject({ kind: 'SAVED', created: false });
    expect(await repository.findBySlug(dropped)).toBeNull();
    expect(await repository.findBySlug(added)).toMatchObject({
      clientId: 'client-2',
      secretCiphertext: 'sealed',
      keyVersion: 2,
    });
    await repository.save({ ...app(name, [kept]), secretCiphertext: null });
    expect((await repository.findByName(name))?.secretCiphertext).toBeNull();
  });

  it('refuses a slug another app serves and saves nothing, then deletes an app', async () => {
    const owner = uid('app');
    const slug = uid('s');
    await repository.save(app(owner, [slug]));
    const other = uid('app');

    expect(await repository.save(app(other, [uid('free'), slug]))).toEqual({
      kind: 'SLUG_TAKEN',
      slug,
    });
    expect(await repository.findByName(other)).toBeNull();
    expect(await repository.deleteByName(owner)).toBe(true);
    expect(await repository.deleteByName(owner)).toBe(false);
    expect(await repository.findBySlug(slug)).toBeNull();
  });
});
