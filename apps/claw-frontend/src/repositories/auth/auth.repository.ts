import { WEB_SESSION_HEADERS, WEB_SESSION_LOGOUT_PATH } from '@/constants/auth.constants';
import { WEB_LOGIN_CLIENT } from '@/constants/client-surface.constants';
import { apiClient } from '@/services/shared/api-client';
import type {
  LoginRequest,
  LoginResponse,
  RegisterRequest,
  RegisterResponse,
  ResendVerificationResponse,
  UserEntitlements,
  UserProfile,
  UpdateOwnProfileRequest,
  DeleteOwnAccountRequest,
  RequestPasswordResetRequest,
  RequestPasswordResetResponse,
  ConfirmPasswordResetRequest,
  ConfirmPasswordResetResponse,
} from '@/types';
import { withValidPlanTerms } from '@/utilities/plan-terms.utility';

export const authRepository = {
  /** The reply carries an access token; the refresh token arrives as an HttpOnly cookie. */
  async login(data: LoginRequest): Promise<LoginResponse> {
    const response = await apiClient.post<LoginResponse>(
      '/auth/login',
      // Names the web app on the session, for presence and usage by app (analytics only).
      { ...data, clientKind: WEB_LOGIN_CLIENT },
      { headers: { ...WEB_SESSION_HEADERS }, withCredentials: true },
    );
    return response.data;
  },

  async register(data: RegisterRequest): Promise<RegisterResponse> {
    const response = await apiClient.post<RegisterResponse>('/auth/register', data);
    return response.data;
  },

  async verifyEmail(token: string): Promise<{ verified: boolean }> {
    const response = await apiClient.post<{ verified: boolean }>(
      '/auth/email-verification/confirm',
      { token },
    );
    return response.data;
  },

  async resendVerification(email: string): Promise<ResendVerificationResponse> {
    const response = await apiClient.post<ResendVerificationResponse>(
      '/auth/email-verification/resend',
      { email },
    );
    return response.data;
  },

  /** Ends the session the cookie names, and clears the cookie. */
  async logout(): Promise<void> {
    await apiClient.post(WEB_SESSION_LOGOUT_PATH, undefined, {
      headers: { ...WEB_SESSION_HEADERS },
      withCredentials: true,
    });
  },

  async me(): Promise<UserProfile> {
    const response = await apiClient.get<UserProfile>('/auth/me');
    return response.data;
  },

  async entitlements(): Promise<UserEntitlements> {
    const response = await apiClient.get<UserEntitlements>('/auth/me/entitlements');
    return withValidPlanTerms(response.data);
  },

  async updateOwnProfile(data: UpdateOwnProfileRequest): Promise<UserProfile> {
    const response = await apiClient.patch<UserProfile>('/users/me', data);
    return response.data;
  },

  async deleteOwnAccount(data: DeleteOwnAccountRequest): Promise<void> {
    await apiClient.delete('/users/me', { data });
  },

  async requestPasswordReset(
    data: RequestPasswordResetRequest,
  ): Promise<RequestPasswordResetResponse> {
    const response = await apiClient.post<RequestPasswordResetResponse>(
      '/auth/password-reset/request',
      data,
    );
    return response.data;
  },

  async confirmPasswordReset(
    data: ConfirmPasswordResetRequest,
  ): Promise<ConfirmPasswordResetResponse> {
    const response = await apiClient.post<ConfirmPasswordResetResponse>(
      '/auth/password-reset/confirm',
      data,
    );
    return response.data;
  },
};
