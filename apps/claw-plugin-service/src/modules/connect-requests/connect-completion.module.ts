import { Module } from '@nestjs/common';

import { ConnectCompletionService } from './connect-completion.service';
import { ConnectRequestsRepository } from './repositories/connect-requests.repository';

/** Only what the OAuth callback needs, so `OAuthModule` can import it without importing the request routes. */
@Module({
  providers: [ConnectCompletionService, ConnectRequestsRepository],
  exports: [ConnectCompletionService, ConnectRequestsRepository],
})
export class ConnectCompletionModule {}
