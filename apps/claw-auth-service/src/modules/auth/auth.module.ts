import { Module } from '@nestjs/common';
import { RedisModule } from '../../infrastructure/redis/redis.module';
import { AuthController } from './controllers/auth.controller';
import { VscodeAuthorizationController } from './controllers/vscode-authorization.controller';
import { BotCheckController } from './controllers/bot-check.controller';
import { WebSessionController } from './controllers/web-session.controller';
import { WebSessionCsrfGuard } from './guards/web-session-csrf.guard';
import { SessionStateInternalController } from './controllers/session-state-internal.controller';
import { SecurityActivityInternalController } from './controllers/security-activity-internal.controller';
import { SecurityActivityService } from './services/security-activity.service';
import { AbuseDefenseModule } from '../abuse-defense/abuse-defense.module';
import { AntiAbuseModule } from '../anti-abuse/anti-abuse.module';
import { AuthService } from './services/auth.service';
import { VscodeAuthorizationService } from './services/vscode-authorization.service';
import { AuthManager } from './managers/auth.manager';
import { TokenSessionManager } from './managers/token-session.manager';
import { SessionRevocationCacheService } from './services/session-revocation-cache.service';
import { AccountBanGateService } from './services/account-ban-gate.service';
import { UserPresenceService } from './services/user-presence.service';
import { AuthRepository } from './repositories/auth.repository';
import { PasswordResetService } from './services/password-reset.service';
import { PasswordResetManager } from './managers/password-reset.manager';
import { PasswordResetRepository } from './repositories/password-reset.repository';
import { UsersRepository } from '../users/repositories/users.repository';
import { RolesModule } from '../roles/roles.module';
import { PlansModule } from '../plans/plans.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { EmailVerificationService } from './services/email-verification.service';
import { EmailVerificationRepository } from './repositories/email-verification.repository';
import { AuthEmailAdapter } from './adapters/auth-email.adapter';
import { AuthEmailRecipientService } from './services/auth-email-recipient.service';
import { EmailDispatchCooldownService } from './services/email-dispatch-cooldown.service';
import { EmailChangeManager } from './managers/email-change.manager';
import { EmailChangeRepository } from './repositories/email-change.repository';
import { EmailChangeService } from './services/email-change.service';
import { AuthRateLimitRepository } from './repositories/auth-rate-limit.repository';
import { AuthRateLimitService } from './services/auth-rate-limit.service';
import { AuthRateLimitGuard } from './guards/auth-rate-limit.guard';
import { AuthRateLimitSuccessInterceptor } from './interceptors/auth-rate-limit-success.interceptor';

@Module({
  imports: [
    RolesModule,
    PlansModule,
    RedisModule,
    AntiAbuseModule,
    AbuseDefenseModule,
    TunableSettingsModule,
  ],
  controllers: [
    AuthController,
    VscodeAuthorizationController,
    BotCheckController,
    SessionStateInternalController,
    SecurityActivityInternalController,
    WebSessionController,
  ],
  providers: [
    AuthService,
    VscodeAuthorizationService,
    AuthManager,
    TokenSessionManager,
    SessionRevocationCacheService,
    AccountBanGateService,
    UserPresenceService,
    AuthRepository,
    PasswordResetService,
    PasswordResetManager,
    PasswordResetRepository,
    UsersRepository,
    EmailVerificationService,
    EmailVerificationRepository,
    AuthEmailAdapter,
    AuthEmailRecipientService,
    EmailDispatchCooldownService,
    EmailChangeRepository,
    EmailChangeManager,
    EmailChangeService,
    AuthRateLimitRepository,
    AuthRateLimitService,
    AuthRateLimitGuard,
    AuthRateLimitSuccessInterceptor,
    WebSessionCsrfGuard,
    SecurityActivityService,
  ],
  exports: [
    AuthService,
    AuthEmailAdapter,
    EmailChangeService,
    SessionRevocationCacheService,
    UserPresenceService,
  ],
})
export class AuthModule {}
