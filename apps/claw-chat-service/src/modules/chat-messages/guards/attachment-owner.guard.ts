import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import { type AuthenticatedRequest } from '../../../common/types';
import { AttachmentInfoClient } from '../clients/attachment-info.client';
import {
  ATTACHMENT_NOT_FOUND_CODE,
  ATTACHMENT_NOT_FOUND_MESSAGE,
} from '../constants/attachment.constants';
import { namedFileIds } from '../utilities/named-file-ids.utility';

/**
 * Every file a send names must belong to the sender.
 *
 * On the controllers, not in the services, so a new surface cannot forget it. Somebody else's file and a missing
 * one get the same 404. When file-service cannot answer, the send goes on: each later reader of a file (context,
 * share copies) names the owner too.
 */
@Injectable()
export class AttachmentOwnerGuard implements CanActivate {
  private readonly logger = new Logger(AttachmentOwnerGuard.name);

  constructor(@Inject(AttachmentInfoClient) private readonly attachments: AttachmentInfoClient) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const fileIds = namedFileIds(request.body);
    if (fileIds.length === 0) {
      return true;
    }
    const refused = await this.attachments.refusedIds(fileIds, request.user.id);
    if (refused.length === 0) {
      return true;
    }
    this.logger.warn(
      `canActivate: user ${request.user.id} named ${String(refused.length)} unusable file(s)`,
    );
    throw new BusinessException(
      ATTACHMENT_NOT_FOUND_MESSAGE,
      ATTACHMENT_NOT_FOUND_CODE,
      HttpStatus.NOT_FOUND,
    );
  }
}
