import React, { useState } from 'react';
import { Redirect, useLocation } from 'wouter';
import { useAuth, mapAuthError } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { AuthApiError } from '../services/authApi';
import { setPending } from '../services/pendingVerification';
import { AuthLayout, AuthLink } from '../components/auth/AuthLayout';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';

export function LoginPage() {
  const { login, isAuthenticated } = useAuth();
  const { t, locale } = useLocale();
  const [, navigate] = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The moment login() succeeds, isAuthenticated flips and this Redirect
  // navigates — no success banner or timer can ever run after it.
  if (isAuthenticated) return <Redirect to="/dashboard" />;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim()) { setError(t('auth.validation.emailRequired')); return; }
    if (password.length < 8) { setError(t('auth.validation.passwordMin')); return; }

    if (loading) return;
    setLoading(true);
    try {
      await login(email, password, locale);
    } catch (err) {
      if (err instanceof AuthApiError && err.code === 'EMAIL_NOT_VERIFIED') {
        // Backend may have just emailed a fresh code; resend cooldown is enforced server-side.
        setPending({ email: email.trim().toLowerCase(), resendAt: 0, expiresAt: 0, notice: true });
        navigate('/verify-email');
        return;
      }
      setError(mapAuthError(err, t));
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title={t('auth.login.title')}
      subtitle={t('auth.login.subtitle')}
      footer={<>{t('auth.login.noAccount')} <AuthLink href="/register">{t('auth.login.createOne')}</AuthLink></>}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg px-4 py-3 text-sm border"
            style={{ background: 'rgba(239,83,80,.08)', borderColor: 'rgba(239,83,80,.25)', color: '#ef5350' }}>
            {error}
          </div>
        )}
        <div className="space-y-2">
          <label htmlFor="login-email" className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
            {t('auth.email')}
          </label>
          <Input
            id="login-email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            disabled={loading}
            required
            className="h-11"
          />
        </div>

        <div className="space-y-2">
          <label htmlFor="login-password" className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
            {t('auth.password')}
          </label>
          <Input
            id="login-password"
            type="password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            disabled={loading}
            required
            minLength={8}
            className="h-11"
          />
        </div>

        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? t('auth.login.submitting') : t('auth.login.submit')}
        </Button>
      </form>
    </AuthLayout>
  );
}
