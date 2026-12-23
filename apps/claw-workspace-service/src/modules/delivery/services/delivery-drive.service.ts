import { HttpStatus, Injectable } from '@nestjs/common';

import { WorkspacePermissionLevel } from '../../../common/enums/workspace-permission-level.enum';
import { WorkspaceProvider } from '../../../common/enums/workspace-provider.enum';
import type { WorkspaceConnector } from '../../../generated/prisma';
import { TokenRefreshManager } from '../../workspace/managers/token-refresh.manager';
import { WorkspaceConnectorRepository } from '../../workspace/repositories/workspace-connector.repository';
import { DeliveryErrorCode } from '../enums/delivery-error-code.enum';
import { deliveryError } from '../utilities/delivery-error.utility';

/** Finds the caller's OWN writable Drive connection. A connection shared by a colleague never counts. */
@Injectable()
export class DeliveryDriveService {
  constructor(
    private readonly connectors: WorkspaceConnectorRepository,
    private readonly tokens: TokenRefreshManager,
  ) {}

  async findOwnConnector(userId: string, connectorId: string | null): Promise<WorkspaceConnector> {
    const usable = await this.connectors.findUsableByUserAndProviders(userId, [
      WorkspaceProvider.GOOGLE_DRIVE,
    ]);
    const found = usable.find(
      (connector) =>
        connector.userId === userId &&
        connector.permissionLevel !== WorkspacePermissionLevel.READ &&
        (connectorId === null || connector.id === connectorId),
    );
    if (found === undefined) {
      throw this.notConnected();
    }
    return found;
  }

  async accessToken(connector: WorkspaceConnector): Promise<string> {
    const token = await this.tokens.getValidAccessToken(connector).catch(() => null);
    if (!token) {
      throw this.notConnected();
    }
    return token;
  }

  private notConnected(): Error {
    return deliveryError(DeliveryErrorCode.DRIVE_NOT_CONNECTED, HttpStatus.CONFLICT);
  }
}
