import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseInterceptors,
  UsePipes,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AllowDuringPasswordChange } from '@claw/shared-auth';
import { resolveSessionOrigin } from '../utilities/session-origin.utility';
import { resolveScreeningOrigin } from '../../anti-abuse/utilities/screening-origin.utility';
import { AuthService } from '../services/auth.service';
import { ConfirmEmailChangeDto, confirmEmailChangeSchema } from '../dto/email-change.dto';
import { EmailChangeService } from '../services/email-change.service';
import type { ResendVerificationResult } from '../types/email-verification.types';
import type { RequestPasswordResetResult } from '../types/password-reset.types';
import { Public } from '../../../app/decorators/public.decorator';
import { CurrentUser } from '../../../app/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { LoginDto, loginSchema, loginScreeningInput, loginSessionClient } from '../dto/login.dto';
import { RegisterDto, registerSchema } from '../dto/register.dto';
import { RefreshTokenDto, refreshTokenSchema } from '../dto/refresh-token.dto';
import { PasswordResetService } from '../services/password-reset.service';
import {
  ConfirmPasswordResetDto,
  confirmPasswordResetSchema,
  RequestPasswordResetDto,
  requestPasswordResetSchema,
} from '../dto/password-reset.dto';
import { AuthenticatedUser } from '../../../common/types';
import { LoginResult, RefreshResult, RegisterResult, UserProfile } from '../types/auth.types';
import { EmailVerificationService } from '../services/email-verification.service';
import {
  ResendVerificationDto,
  resendVerificationSchema,
  VerifyEmailDto,
  verifyEmailSchema,
} from '../dto/email-verification.dto';
import { AuthRateLimit } from '../decorators/auth-rate-limit.decorator';
import { AuthRateLimitPolicy } from '../enums/auth-rate-limit-policy.enum';
import type { WebLoginResult } from '../types/web-session.types';
import { setWebRefreshCookie, toWebTokenPair } from '../utilities/web-refresh-cookie.utility';
import {
  assertNotWebPageRequest,
  assertOwnWebAppRequest,
  isWebPageRequest,
} from '../utilities/web-session-request.utility';
import { SessionRefreshActivityInterceptor } from '../interceptors/session-refresh-activity.interceptor';
import { SignInActivityInterceptor } from '../interceptors/sign-in-activity.interceptor';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly passwordResetService: PasswordResetService,
    private readonly emailVerificationService: EmailVerificationService,
    private readonly emailChangeService: EmailChangeService,
  ) {}

  @Public()
  @Post('register')
  @AuthRateLimit(AuthRateLimitPolicy.REGISTER)
  @HttpCode(HttpStatus.CREATED)
  @UsePipes(new ZodValidationPipe(registerSchema))
  async register(@Body() dto: RegisterDto, @Req() request: Request): Promise<RegisterResult> {
    const origin = await resolveScreeningOrigin(request.headers, request.socket.remoteAddress);
    return this.authService.register(dto, origin);
  }

  /**
   * One route, two shapes (ADR-279). A web page gets its refresh token in an
   * HttpOnly cookie and never in the body; VS Code, the command line and API
   * clients get both tokens in the body, as before.
   */
  @Public()
  @Post('login')
  @AuthRateLimit(AuthRateLimitPolicy.LOGIN)
  @UseInterceptors(SignInActivityInterceptor)
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ZodValidationPipe(loginSchema))
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResult | WebLoginResult> {
    const fromWebPage = isWebPageRequest(request.headers);
    if (fromWebPage) {
      // Another site's form must not be able to sign this browser in (login CSRF).
      assertOwnWebAppRequest(request.headers);
    }
    const origin = await resolveSessionOrigin(request.headers, request.socket.remoteAddress);
    const client = loginSessionClient(dto);
    const result = await this.authService.login(
      dto.email,
      dto.password,
      { ...client, origin },
      loginScreeningInput(dto),
    );
    if (!fromWebPage) {
      return result;
    }
    setWebRefreshCookie(response, result.tokens, client.persistent ?? true);
    return { ...result, tokens: toWebTokenPair(result.tokens) };
  }

  /** For clients that hold their own refresh token. The web app uses `auth/web-session/refresh`. */
  @Public()
  @Post('refresh')
  @AuthRateLimit(AuthRateLimitPolicy.REFRESH)
  @UseInterceptors(SessionRefreshActivityInterceptor)
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ZodValidationPipe(refreshTokenSchema))
  async refresh(@Body() dto: RefreshTokenDto, @Req() request: Request): Promise<RefreshResult> {
    assertNotWebPageRequest(request.headers);
    return this.authService.refresh(dto.refreshToken);
  }

  @AllowDuringPasswordChange()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    return this.authService.logout(user.id, user.sessionId, user.clientSurface);
  }

  @AllowDuringPasswordChange()
  @Get('me')
  async me(@CurrentUser() user: AuthenticatedUser): Promise<UserProfile> {
    return this.authService.getProfile(user.id);
  }

  @Public()
  @Post('password-reset/request')
  @AuthRateLimit(AuthRateLimitPolicy.PASSWORD_RESET_REQUEST)
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ZodValidationPipe(requestPasswordResetSchema))
  async requestPasswordReset(
    @Body() dto: RequestPasswordResetDto,
  ): Promise<RequestPasswordResetResult> {
    return this.passwordResetService.requestReset(dto.email);
  }

  @Public()
  @Post('password-reset/confirm')
  @AuthRateLimit(AuthRateLimitPolicy.PASSWORD_RESET_CONFIRM)
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ZodValidationPipe(confirmPasswordResetSchema))
  async confirmPasswordReset(@Body() dto: ConfirmPasswordResetDto): Promise<{ reset: boolean }> {
    return this.passwordResetService.confirmReset(dto.token, dto.password);
  }

  @Public()
  @Post('email-verification/resend')
  @AuthRateLimit(AuthRateLimitPolicy.EMAIL_VERIFICATION_RESEND)
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ZodValidationPipe(resendVerificationSchema))
  async resendVerification(@Body() dto: ResendVerificationDto): Promise<ResendVerificationResult> {
    return this.emailVerificationService.resend(dto.email);
  }

  @Public()
  @Post('email-verification/confirm')
  @AuthRateLimit(AuthRateLimitPolicy.EMAIL_VERIFICATION_CONFIRM)
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ZodValidationPipe(verifyEmailSchema))
  async verifyEmail(@Body() dto: VerifyEmailDto): Promise<{ verified: boolean }> {
    return this.emailVerificationService.verify(dto.token);
  }

  @Public()
  @Post('email-change/confirm')
  @AuthRateLimit(AuthRateLimitPolicy.EMAIL_CHANGE_CONFIRM)
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ZodValidationPipe(confirmEmailChangeSchema))
  async confirmEmailChange(@Body() dto: ConfirmEmailChangeDto): Promise<{ changed: boolean }> {
    return this.emailChangeService.confirmEmailChange(dto.token);
  }
}
