import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { constantTimeEqual } from '../../common/utilities/constant-time-equal.utility';
import { AppConfig } from '../config/app.config';

/**
 * The internal routes other services call: `Authorization: Service <INTER_SERVICE_AUTH_TOKEN>`, compared in
 * constant time. A user's JWT never opens them. Same header and rule as file-service and research-service.
 */
@Injectable()
export class ServiceTokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | undefined> }>();
    const header = request.headers?.['authorization'];
    if (!header?.startsWith('Service ')) {
      throw new UnauthorizedException('Service token required');
    }
    const provided = header.slice('Service '.length);
    if (!constantTimeEqual(provided, AppConfig.get().INTER_SERVICE_AUTH_TOKEN)) {
      throw new UnauthorizedException('Invalid service token');
    }
    return true;
  }
}
