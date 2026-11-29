import type { AddressInfo } from 'node:net';
import { type CanActivate, type ExecutionContext, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GlobalExceptionFilter } from '../../../../app/filters/global-exception.filter';
import { AgentAuthRateLimitGuard } from '../../../auth-rate-limit/guards/agent-auth-rate-limit.guard';
import { OrganizationRole } from '../../../../generated/prisma';
import { OrganizationRepository } from '../../repositories/organization.repository';
import { OrganizationAccessService } from '../../services/organization-access.service';
import { SamlService } from '../../services/saml.service';
import {
  createTestIdp,
  signedResponse,
  TEST_ISSUER,
  TEST_NAME_ID,
} from '../../utilities/__tests__/saml-test-idp.helper';
import { SamlController } from '../saml.controller';

const roles: Record<string, OrganizationRole> = {
  'user-admin': OrganizationRole.ADMIN,
  'user-member': OrganizationRole.MEMBER,
};

/** Stands in for the JWT guard: the caller is whoever `x-test-user` names. */
class HeaderUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string>;
      user?: { id: string; email: string; role: string };
    }>();
    const id = request.headers['x-test-user'] ?? 'nobody';
    request.user = { id, email: `${id}@claw.local`, role: 'USER' };
    return true;
  }
}

describe('SAML metadata and callback over HTTP', () => {
  const idp = createTestIdp();
  const attacker = createTestIdp();
  let app: INestApplication;
  let base = '';
  const org = { id: 'org-1', slug: 'acme', ssoEnabled: false, ssoMetadataJson: null as unknown };

  beforeAll(async () => {
    const repository = {
      findBySlug: (slug: string) => Promise.resolve(slug === org.slug ? { ...org } : null),
      findMembershipForUser: (organizationId: string, userId: string) => {
        const role = roles[userId];
        return Promise.resolve(role === undefined ? null : { organizationId, userId, role });
      },
      updateMetadata: (_id: string, data: { ssoEnabled: boolean; ssoMetadataJson: unknown }) => {
        Object.assign(org, data);
        return Promise.resolve(org);
      },
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [SamlController],
      providers: [
        SamlService,
        OrganizationAccessService,
        { provide: OrganizationRepository, useValue: repository },
        { provide: APP_GUARD, useClass: HeaderUserGuard },
      ],
    })
      .overrideGuard(AgentAuthRateLimitGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.listen(0);
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    org.ssoEnabled = false;
    org.ssoMetadataJson = null;
  });

  const post = async (
    path: string,
    body: unknown,
    user = 'nobody',
  ): Promise<{ status: number; json: Record<string, unknown> }> => {
    const response = await fetch(`${base}/agent/organizations/acme/sso/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-user': user },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      json: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>),
    };
  };

  const callback = (xml: string): ReturnType<typeof post> =>
    post('callback', {
      organizationSlug: 'acme',
      SAMLResponse: Buffer.from(xml, 'utf8').toString('base64'),
    });

  const save = (fingerprints?: string[], user = 'user-admin'): ReturnType<typeof post> =>
    post(
      'metadata',
      {
        expectedIssuer: TEST_ISSUER,
        ...(fingerprints === undefined ? {} : { acceptedFingerprintsSha256: fingerprints }),
      },
      user,
    );

  it('signs in with the saved certificate, pasted with colons and capitals', async () => {
    const spelled = (idp.fingerprint.toUpperCase().match(/.{2}/g) ?? []).join(':');
    expect((await save([spelled])).status).toBe(204);
    expect(org.ssoMetadataJson).toMatchObject({ acceptedFingerprintsSha256: [idp.fingerprint] });

    const result = await callback(signedResponse(idp));

    expect(result.status).toBe(200);
    expect(result.json).toMatchObject({ nameId: TEST_NAME_ID, orgId: 'org-1' });
  });

  it.each([
    ['an attacker’s own key', () => signedResponse(attacker, { nameId: 'owner@acme.test' })],
    [
      'a NameID changed after signing',
      () => signedResponse(idp).replace(`NameID>${TEST_NAME_ID}`, 'NameID>owner@acme.test'),
    ],
    ['a bare public key', () => signedResponse(idp, { certificate: idp.barePublicKey })],
  ])('answers 401 to %s and returns no identity', async (_name, build) => {
    await save([idp.fingerprint]);

    const result = await callback(build());

    expect(result.status).toBe(401);
    expect(result.json['code']).toBe('SAML_VERIFICATION_FAILED');
    expect(JSON.stringify(result.json)).not.toContain('@acme.test');
  });

  it('answers 401 while no fingerprint is saved, even to a genuine response', async () => {
    expect((await save()).status).toBe(204);

    const result = await callback(signedResponse(idp));

    expect(result.status).toBe(401);
    expect(result.json['code']).toBe('SAML_VERIFICATION_FAILED');
  });

  it('refuses a fingerprint that is not one with 400', async () => {
    expect((await save(['not-a-fingerprint'])).status).toBe(400);
    expect(org.ssoEnabled).toBe(false);
  });

  it.each([
    ['a member', 'user-member', 403],
    ['a stranger', 'user-stranger', 404],
  ])('does not let %s choose the trusted certificate', async (_name, user, status) => {
    expect((await save([attacker.fingerprint], user)).status).toBe(status);
    expect(org.ssoMetadataJson).toBeNull();
  });
});
