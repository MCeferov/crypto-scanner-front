import React, { useState } from 'react';
import { Redirect, useLocation } from 'wouter';
import { useAuth, mapAuthError } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { AuthApiError } from '../services/authApi';
import { setPending } from '../services/pendingVerification';
import { AuthLayout, AuthLink } from '../components/auth/AuthLayout';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';

export function RegisterPage() {
  const { signup, isAuthenticated } = useAuth();
  const { t, locale } = useLocale();
  const [, navigate] = useLocation();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [usernameError, setUsernameError] = useState<string | null>(null);

  if (isAuthenticated) return <Redirect to="/dashboard" />;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setEmailError(null);
    setUsernameError(null);

    if (username.trim().length < 3) { setError(t('auth.validation.usernameMin')); return; }
    if (!/^[a-zA-Z0-9_]+$/.test(username.trim())) { setError(t('auth.validation.usernameChars')); return; }
    if (!email.trim()) { setError(t('auth.validation.emailRequired')); return; }
    if (password.length < 8) { setError(t('auth.validation.passwordMin')); return; }
    if (password !== confirm) { setError(t('auth.validation.passwordMismatch')); return; }

    if (loading) return;
    setLoading(true);
    try {
      const res = await signup(username, email, password, locale);
      // No token yet — continue on the OTP screen. Only the email is kept.
      setPending({
        email: res.email ?? email.trim().toLowerCase(),
        resendAt: Date.now() + (res.resendAfterSeconds ?? 60) * 1000,
        expiresAt: Date.now() + (res.expiresInSeconds ?? 600) * 1000,
      });
      navigate('/verify-email');
    } catch (err) {
      if (err instanceof AuthApiError && err.code === 'EMAIL_EXISTS') {
        setEmailError(t('auth.errors.emailExists'));
      } else if (err instanceof AuthApiError && err.code === 'USERNAME_EXISTS') {
        setUsernameError(t('auth.errors.usernameExists'));
      } else if (err instanceof AuthApiError && err.code === 'ALREADY_EXISTS') {
        setEmailError(t('auth.errors.alreadyExists'));
      } else {
        setError(mapAuthError(err, t));
      }
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title={t('auth.register.title')}
      subtitle={t('auth.register.subtitle')}
      footer={<>{t('auth.register.haveAccount')} <AuthLink href="/login">{t('auth.register.signIn')}</AuthLink></>}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg px-4 py-3 text-sm border"
            style={{ background: 'rgba(239,83,80,.08)', borderColor: 'rgba(239,83,80,.25)', color: '#ef5350' }}>
            {error}
          </div>
        )}
        <div className="space-y-2">
          <label htmlFor="reg-username" className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
            {t('auth.username')}
          </label>
          <Input
            id="reg-username"
            type="text"
            placeholder="trader_pro"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            disabled={loading}
            required
            minLength={3}
            maxLength={50}
            aria-invalid={!!usernameError}
            className="h-11"
          />
          {usernameError && <p className="text-xs" style={{ color: '#ef5350' }}>{usernameError}</p>}
        </div>

        <div className="space-y-2">
          <label htmlFor="reg-email" className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
            {t('auth.email')}
          </label>
          <Input
            id="reg-email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            disabled={loading}
            required
            aria-invalid={!!emailError}
            className="h-11"
          />
          {emailError && <p className="text-xs" style={{ color: '#ef5350' }}>{emailError}</p>}
        </div>

        <div className="space-y-2">
          <label htmlFor="reg-password" className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
            {t('auth.password')}
          </label>
          <Input
            id="reg-password"
            type="password"
            placeholder={t('auth.passwordPlaceholder')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            disabled={loading}
            required
            minLength={8}
            className="h-11"
          />
        </div>

        <div className="space-y-2">
          <label htmlFor="reg-confirm" className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
            {t('auth.confirmPassword')}
          </label>
          <Input
            id="reg-confirm"
            type="password"
            placeholder={t('auth.confirmPlaceholder')}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            disabled={loading}
            required
            minLength={8}
            className="h-11"
          />
        </div>

        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? t('auth.register.submitting') : t('auth.register.submit')}
        </Button>
      </form>
    </AuthLayout>
  );
}
