import { API_BASE } from './apiBase';

const TOKEN_KEY = 'auth_token';

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  emailVerified?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  message: string;
  user: AuthUser;
  token: string;
}

export interface MeResponse {
  user: AuthUser;
}

/** Signup no longer returns a token — the account must be verified by email OTP first. */
export interface SignupResponse {
  message: string;
  user: AuthUser;
  email: string;
  verificationRequired: true;
  expiresInSeconds?: number;
  resendAfterSeconds?: number;
}

export interface ResendResponse {
  message: string;
  resendAfterSeconds?: number;
  expiresInSeconds?: number;
}

export class AuthApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public retryAfterSec?: number,
  ) {
    super(message);
    this.name = 'AuthApiError';
  }
}

type AuthFailureHandler = () => void;
let authFailureHandler: AuthFailureHandler | null = null;

/** Register once from AuthProvider — clears React session on 401 */
export function setAuthFailureHandler(handler: AuthFailureHandler | null): void {
  authFailureHandler = handler;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearStoredToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

async function authFetch<T>(
  path: string,
  options: RequestInit = {},
  auth = true,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  if (auth) {
    const token = getStoredToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });

  let data: { message?: string; code?: string; retryAfterSec?: number } & T;
  try {
    data = await res.json();
  } catch {
    throw new AuthApiError('Invalid server response', res.status);
  }

  if (!res.ok) {
    if (res.status === 401 && auth) {
      clearStoredToken();
      authFailureHandler?.();
    }
    const headerRetry = Number(res.headers.get('Retry-After'));
    const retryAfterSec =
      typeof data.retryAfterSec === 'number' ? data.retryAfterSec
      : Number.isFinite(headerRetry) && headerRetry > 0 ? headerRetry
      : undefined;
    throw new AuthApiError(data.message ?? 'Request failed', res.status, data.code, retryAfterSec);
  }

  return data;
}

export async function signup(
  username: string,
  email: string,
  password: string,
  locale?: string,
): Promise<SignupResponse> {
  return authFetch<SignupResponse>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ username, email, password, locale }),
  }, false);
}

/** The only place besides login() that returns a token. `code` stays a string to keep leading zeros. */
export async function verifyEmail(email: string, code: string): Promise<AuthResponse> {
  return authFetch<AuthResponse>('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ email, code }),
  }, false);
}

export async function resendVerification(email: string, locale?: string): Promise<ResendResponse> {
  return authFetch<ResendResponse>('/api/auth/resend-verification', {
    method: 'POST',
    body: JSON.stringify({ email, locale }),
  }, false);
}

export async function login(email: string, password: string, locale?: string): Promise<AuthResponse> {
  return authFetch<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password, locale }),
  }, false);
}

export async function logout(): Promise<void> {
  try {
    await authFetch<{ message: string }>('/api/auth/logout', { method: 'POST' });
  } catch {
    // Client-side logout still proceeds if server is unreachable
  }
}

export async function fetchMe(): Promise<AuthUser> {
  const data = await authFetch<MeResponse>('/api/auth/me');
  return data.user;
}

/** Gated features granted to the signed-in user (e.g. "composite"). */
export async function fetchFeatures(): Promise<string[]> {
  const res = await authFetch<{ features: string[] }>('/api/auth/features', { method: 'GET' });
  return Array.isArray(res.features) ? res.features : [];
}
