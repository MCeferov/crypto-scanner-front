import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  type AuthUser,
  clearStoredToken,
  fetchMe,
  getStoredToken,
  login as apiLogin,
  logout as apiLogout,
  setAuthFailureHandler,
  setStoredToken,
  signup as apiSignup,
  verifyEmail as apiVerifyEmail,
  resendVerification as apiResendVerification,
  AuthApiError,
  type SignupResponse,
  type ResendResponse,
} from '../services/authApi';
import type { TranslateFn } from '../i18n';

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string, locale?: string) => Promise<void>;
  /** Creates the account only — no token, no session. Continue with verifyEmail(). */
  signup: (
    username: string,
    email: string,
    password: string,
    locale?: string,
  ) => Promise<SignupResponse>;
  verifyEmail: (email: string, code: string) => Promise<void>;
  resendVerification: (email: string, locale?: string) => Promise<ResendResponse>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** JWT exp yoxlaması — mid-session timeout üçün */
function tokenExpiresAtMs(token: string): number | null {
  try {
    // JWT payload base64url-dir (-, _ və padding yoxdur); atob yalnız standart
    // base64 qəbul edir — əvvəllər əksər tokenlərdə xəta verirdi və exp heç
    // oxunmurdu (nəticədə hər 30 s /me sorğusu gedirdi).
    const part = (token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '=')));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

function formatWait(sec: number): string {
  if (sec < 60) return `${sec}s`;
  return `${Math.ceil(sec / 60)} min`;
}

/** Localised message for an auth API failure. Field-specific 409s are handled by the form. */
export function mapAuthError(err: unknown, t: TranslateFn): string {
  if (err instanceof AuthApiError) {
    switch (err.code) {
      case 'INVALID_CREDENTIALS': return t('auth.errors.invalidCredentials');
      case 'INVALID_CODE': return t('auth.errors.invalidCode');
      case 'CODE_EXPIRED': return t('auth.errors.codeExpired');
      case 'TOO_MANY_ATTEMPTS': return t('auth.errors.tooManyAttempts');
      case 'VERIFICATION_COOLDOWN':
        return t('auth.errors.cooldown', { time: formatWait(err.retryAfterSec ?? 60) });
      case 'EMAIL_EXISTS': return t('auth.errors.emailExists');
      case 'USERNAME_EXISTS': return t('auth.errors.usernameExists');
      case 'ALREADY_EXISTS': return t('auth.errors.alreadyExists');
      case 'EMAIL_SEND_FAILED': return t('auth.errors.emailSendFailed');
      case 'EMAIL_NOT_CONFIGURED': return t('auth.errors.serverError');
    }
    if (err.status === 429) {
      return err.retryAfterSec
        ? t('auth.errors.rateLimitRetry', { time: formatWait(err.retryAfterSec) })
        : t('auth.errors.rateLimit');
    }
    if (err.status === 401) return t('auth.errors.invalidCredentials');
    if (err.status >= 500) return t('auth.errors.serverError');
    return err.message;
  }
  // fetch() rejects with a TypeError when the API is unreachable
  if (err instanceof TypeError) return t('auth.errors.network');
  return t('auth.errors.unknown');
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const clearSession = useCallback(() => {
    clearStoredToken();
    setUser(null);
  }, []);

  useEffect(() => {
    setAuthFailureHandler(() => setUser(null));
    return () => setAuthFailureHandler(null);
  }, []);

  const restoreSession = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setIsLoading(false);
      return;
    }
    const exp = tokenExpiresAtMs(token);
    if (exp !== null && Date.now() >= exp) {
      clearSession();
      setIsLoading(false);
      return;
    }
    try {
      const me = await fetchMe();
      setUser(me);
    } catch (err) {
      // Only a definitive auth rejection invalidates the session. A network
      // blip or a restarting API must not log the user out.
      if (err instanceof AuthApiError && (err.status === 401 || err.status === 403)) {
        clearSession();
      }
    } finally {
      setIsLoading(false);
    }
  }, [clearSession]);

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  // JWT timeout: exp-ə yaxın /me yoxla (1m test və production üçün)
  useEffect(() => {
    if (!user) return;
    const token = getStoredToken();
    if (!token) return;

    const exp = tokenExpiresAtMs(token);
    const timeouts: ReturnType<typeof setTimeout>[] = [];
    let interval: ReturnType<typeof setInterval> | null = null;

    const revalidate = async () => {
      try {
        setUser(await fetchMe());
      } catch (err) {
        if (err instanceof AuthApiError && (err.status === 401 || err.status === 403)) {
          clearSession();
        }
      }
    };

    if (exp !== null) {
      const msLeft = exp - Date.now();
      if (msLeft <= 0) {
        clearSession();
        return;
      }
      timeouts.push(setTimeout(revalidate, Math.max(1_000, msLeft - 2_000)));
      timeouts.push(setTimeout(clearSession, msLeft + 250));
    } else {
      interval = setInterval(revalidate, 30_000);
    }

    return () => {
      timeouts.forEach(clearTimeout);
      if (interval) clearInterval(interval);
    };
  }, [user, clearSession]);

  const login = useCallback(async (email: string, password: string, locale?: string) => {
    const res = await apiLogin(email.trim().toLowerCase(), password, locale);
    setStoredToken(res.token);
    setUser(res.user);
  }, []);

  const signup = useCallback(
    (username: string, email: string, password: string, locale?: string) =>
      apiSignup(username.trim(), email.trim().toLowerCase(), password, locale),
    [],
  );

  const verifyEmail = useCallback(async (email: string, code: string) => {
    const res = await apiVerifyEmail(email.trim().toLowerCase(), code);
    setStoredToken(res.token);
    setUser(res.user);
  }, []);

  const resendVerification = useCallback(
    (email: string, locale?: string) =>
      apiResendVerification(email.trim().toLowerCase(), locale),
    [],
  );

  const logout = useCallback(async () => {
    await apiLogout();
    clearSession();
  }, [clearSession]);

  const value = useMemo<AuthContextValue>(() => ({
    user,
    isAuthenticated: !!user,
    isLoading,
    login,
    signup,
    verifyEmail,
    resendVerification,
    logout,
  }), [user, isLoading, login, signup, verifyEmail, resendVerification, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
