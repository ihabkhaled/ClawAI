import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../../app/config/app.config';
import { trimTrailingCharacters } from '../../../common/utilities/trailing-characters.utility';
import { ChannelKeyring } from './channel-keyring';

/** The production keyring: the service encryption key and the public app URL. */
@Injectable()
export class AppConfigChannelKeyring extends ChannelKeyring {
  masterKey(): string {
    return AppConfig.get().ENCRYPTION_KEY;
  }

  publicOrigin(): string {
    return trimTrailingCharacters(AppConfig.get().NEXT_PUBLIC_APP_URL, '/');
  }
}
