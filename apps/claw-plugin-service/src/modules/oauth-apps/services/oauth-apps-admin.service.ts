import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { AdminAuditAction, AdminAuditTarget } from '../../../common/enums/admin-audit-action.enum';
import { OAuthAppErrorCode } from '../../../common/enums/oauth-app-error-code.enum';
import { OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';
import { AdminAuditService } from '../../admin-curation/services/admin-audit.service';
import { EGRESS_ALLOWED_PORTS } from '../../egress/constants/egress.constants';
import { assertPublicUrl } from '../../egress/utilities/assert-public-url.utility';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { OAUTH_APP_SEAL_PREFIX, OAUTH_APP_SEAL_USER } from '../constants/oauth-apps.constants';
import { type PutOAuthAppBody } from '../dto/oauth-app.dto';
import { OAuthAppsRepository } from '../repositories/oauth-apps.repository';
import {
  type OAuthAppRecord,
  type OAuthAppSaveResult,
  type OAuthAppView,
  type OAuthAppWrite,
} from '../types/oauth-app.types';
import { isUniqueViolation } from '../utilities/is-unique-violation.utility';
import { toStringParams } from '../utilities/string-params.utility';

/**
 * The admin's OAuth apps. The client secret is typed once, sealed here and never comes back: a view says
 * only `hasSecret`. The audit row carries the app's name, its slugs and whether the secret changed.
 * Nothing in a thrown message quotes a value.
 */
@Injectable()
export class OAuthAppsAdminService {
  constructor(
    private readonly repository: OAuthAppsRepository,
    private readonly crypto: CredentialCryptoManager,
    private readonly audit: AdminAuditService,
  ) {}

  async list(): Promise<OAuthAppView[]> {
    return (await this.repository.list()).map((record) => this.view(record));
  }

  async put(actorId: string, name: string, body: PutOAuthAppBody): Promise<OAuthAppView> {
    const urls = this.checkedUrls(body);
    const existing = await this.repository.findByName(name);
    const sealed = this.secretChange(existing, name, body);
    const result = await this.save({
      name,
      clientId: body.clientId,
      secretCiphertext: sealed === undefined || sealed === null ? sealed : sealed.ciphertext,
      keyVersion: sealed === undefined || sealed === null ? 1 : sealed.keyVersion,
      tokenAuthMethod: body.tokenAuthMethod,
      scopeSeparator: body.scopeSeparator,
      extraAuthorizeParams: body.extraAuthorizeParams,
      usePkce: body.usePkce,
      ...urls,
      slugs: [...new Set(body.slugs)],
      actorId,
    });
    if (result.kind === 'SLUG_TAKEN') {
      throw new ConflictException({
        message: 'A platform in the list is already served by another app',
        errorCode: OAuthAppErrorCode.SLUG_TAKEN,
      });
    }
    await this.audit.record(
      actorId,
      AdminAuditAction.OAUTH_APP_SAVED,
      AdminAuditTarget.OAUTH_APP,
      name,
      {
        created: result.created,
        slugs: result.record.slugs,
        tokenAuthMethod: body.tokenAuthMethod,
        usePkce: body.usePkce,
        secretChanged: body.clientSecret !== undefined || body.clearSecret,
      },
    );
    return this.view(result.record);
  }

  /** One transaction in the repository; two admins saving the same new slug at once lose cleanly to a 409. */
  private async save(write: OAuthAppWrite): Promise<OAuthAppSaveResult> {
    try {
      return await this.repository.save(write);
    } catch (error) {
      if (isUniqueViolation(error)) return { kind: 'SLUG_TAKEN', slug: '' };
      throw error;
    }
  }

  async remove(actorId: string, name: string): Promise<void> {
    const existing = await this.repository.findByName(name);
    if (existing === null || !(await this.repository.deleteByName(name))) {
      throw new NotFoundException({
        message: 'OAuth app not found',
        errorCode: OAuthAppErrorCode.NOT_FOUND,
      });
    }
    await this.audit.record(
      actorId,
      AdminAuditAction.OAUTH_APP_DELETED,
      AdminAuditTarget.OAUTH_APP,
      name,
      {
        slugs: existing.slugs,
      },
    );
  }

  /**
   * Undefined keeps what is stored, null removes it, a sealed value replaces it. A method that proves
   * itself with a secret needs one, either stored already or sent now.
   */
  private secretChange(
    existing: OAuthAppRecord | null,
    name: string,
    body: PutOAuthAppBody,
  ): { ciphertext: string; keyVersion: number } | null | undefined {
    if (body.tokenAuthMethod === OAuthTokenAuthMethod.NONE || body.clearSecret) {
      if (body.tokenAuthMethod !== OAuthTokenAuthMethod.NONE) this.requireSecret(false);
      return null;
    }
    if (body.clientSecret === undefined) {
      this.requireSecret(existing !== null && existing.secretCiphertext !== null);
      return undefined;
    }
    // Bound to the name, which is unique and never changes, so a new app can be sealed before it has an id.
    return this.crypto.seal(
      body.clientSecret,
      OAUTH_APP_SEAL_USER,
      `${OAUTH_APP_SEAL_PREFIX}${name}`,
    );
  }

  private requireSecret(present: boolean): void {
    if (present) return;
    throw new UnprocessableEntityException({
      message: 'This token method needs a client secret',
      errorCode: OAuthAppErrorCode.SECRET_REQUIRED,
    });
  }

  private checkedUrls(body: PutOAuthAppBody): {
    authorizeUrl: string | null;
    tokenUrl: string | null;
    revocationUrl: string | null;
  } {
    return {
      authorizeUrl: this.checkedUrl(body.authorizeUrl),
      tokenUrl: this.checkedUrl(body.tokenUrl),
      revocationUrl: this.checkedUrl(body.revocationUrl),
    };
  }

  private checkedUrl(raw: string | null): string | null {
    if (raw === null) return null;
    try {
      return assertPublicUrl(raw, { allowedPorts: EGRESS_ALLOWED_PORTS }).url.href;
    } catch {
      throw new UnprocessableEntityException({
        message: 'That address cannot be used for sign-in',
        errorCode: OAuthAppErrorCode.URL_BLOCKED,
      });
    }
  }

  private view(record: OAuthAppRecord): OAuthAppView {
    return {
      name: record.name,
      clientId: record.clientId,
      hasSecret: record.secretCiphertext !== null,
      tokenAuthMethod: record.tokenAuthMethod,
      scopeSeparator: record.scopeSeparator,
      extraAuthorizeParams: toStringParams(record.extraAuthorizeParams),
      usePkce: record.usePkce,
      authorizeUrl: record.authorizeUrl,
      tokenUrl: record.tokenUrl,
      revocationUrl: record.revocationUrl,
      slugs: record.slugs,
      updatedAt: record.updatedAt.toISOString(),
    };
  }
}
