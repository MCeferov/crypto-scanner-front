import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Redirect, useLocation } from 'wouter';
import { useAuth, mapAuthError } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { AuthApiError } from '../services/authApi';
import { clearPending, getPending, setPending } from '../services/pendingVerification';
import { AuthLayout } from '../components/auth/AuthLayout';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '../components/ui/input-otp';
import { Button } from '../components/ui/button';

const CODE_LENGTH = 6;
const DEFAULT_RESEND_SECONDS = 60;

function secondsUntil(ts: number, now: number): number {
  return Math.max(0, Math.ceil((ts - now) / 1000));
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function VerifyEmailPage() {
  const { verifyEmail, resendVerification, isAuthenticated } = useAuth();
  const { t, locale } = useLocale();
  const [, navigate] = useLocation();

  // Read once: the pending record is written by Register/Login before navigating here.
  const [pending, setPendingState] = useState(getPending);
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    pending?.notice ? t('auth.verify.codeSentLogin') : null,
  );
  // TOO_MANY_ATTEMPTS voids the code: only "resend" makes sense until a new one is sent.
  const [codeVoid, setCodeVoid] = useState(false);
  const [highlightResend, setHighlightResend] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const otpRef = useRef<React.ElementRef<typeof InputOTP>>(null);
  const submitting = useRef(false);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const email = pending?.email ?? '';
  const resendLeft = pending ? secondsUntil(pending.resendAt, now) : 0;
  const expiresLeft = pending && pending.expiresAt ? secondsUntil(pending.expiresAt, now) : null;
  const expired = expiresLeft === 0;

  const updatePending = useCallback((patch: { resendAt?: number; expiresAt?: number }) => {
    setPendingState((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch, notice: false };
      setPending(next);
      return next;
    });
  }, []);

  const submit = useCallback(async (value: string) => {
    if (submitting.current || value.length !== CODE_LENGTH || !email) return;
    submitting.current = true;
    setVerifying(true);
    setError(null);
    setNotice(null);
    try {
      await verifyEmail(email, value);
      clearPending();
      // isAuthenticated flips and the Redirect below navigates.
    } catch (err) {
      setError(mapAuthError(err, t));
      if (err instanceof AuthApiError) {
        if (err.code === 'INVALID_CODE') {
          setCode('');
          setTimeout(() => otpRef.current?.focus(), 0);
        } else if (err.code === 'CODE_EXPIRED') {
          setCode('');
          setHighlightResend(true);
        } else if (err.code === 'TOO_MANY_ATTEMPTS') {
          setCode('');
          setCodeVoid(true);
          setHighlightResend(true);
        }
      }
    } finally {
      submitting.current = false;
      setVerifying(false);
    }
  }, [email, verifyEmail, t]);

  const handleResend = async () => {
    if (resending || resendLeft > 0 || !email) return;
    setResending(true);
    setError(null);
    setNotice(null);
    try {
      const res = await resendVerification(email, locale);
      updatePending({
        resendAt: Date.now() + (res.resendAfterSeconds ?? DEFAULT_RESEND_SECONDS) * 1000,
        expiresAt: Date.now() + (res.expiresInSeconds ?? 600) * 1000,
      });
      setCode('');
      setCodeVoid(false);
      setHighlightResend(false);
      setNotice(t('auth.verify.codeSent'));
      setTimeout(() => otpRef.current?.focus(), 0);
    } catch (err) {
      if (err instanceof AuthApiError && err.code === 'VERIFICATION_COOLDOWN') {
        updatePending({ resendAt: Date.now() + (err.retryAfterSec ?? DEFAULT_RESEND_SECONDS) * 1000 });
      } else {
        setError(mapAuthError(err, t));
      }
    } finally {
      setResending(false);
    }
  };

  const changeEmail = () => {
    clearPending();
    navigate('/register');
  };

  if (isAuthenticated) return <Redirect to="/dashboard" />;
  if (!pending) return <Redirect to="/register" />;

  const showExpired = expired && !error;
  const resendHighlighted = highlightResend || expired;

  return (
    <AuthLayout
      title={t('auth.verify.title')}
      subtitle={t('auth.verify.subtitle')}
      footer={
        <button type="button" onClick={changeEmail} className="font-semibold hover:underline" style={{ color: 'var(--accent)' }}>
          {t('auth.verify.changeEmail')}
        </button>
      }
    >
      <div className="space-y-5">
        <p className="text-sm font-semibold break-all text-center" style={{ color: 'var(--text)' }}>{email}</p>

        {notice && (
          <div className="rounded-lg px-4 py-3 text-sm border"
            style={{ background: 'rgba(38,166,154,.08)', borderColor: 'rgba(38,166,154,.25)', color: '#26a69a' }}>
            {notice}
          </div>
        )}
        {(error || showExpired) && (
          <div role="alert" className="rounded-lg px-4 py-3 text-sm border"
            style={{ background: 'rgba(239,83,80,.08)', borderColor: 'rgba(239,83,80,.25)', color: '#ef5350' }}>
            {error ?? t('auth.errors.codeExpired')}
          </div>
        )}

        <div className="flex justify-center">
          <InputOTP
            ref={otpRef}
            maxLength={CODE_LENGTH}
            value={code}
            onChange={setCode}
            onComplete={submit}
            inputMode="numeric"
            pattern="^[0-9]*$"
            autoComplete="one-time-code"
            aria-label={t('auth.verify.codeLabel')}
            disabled={verifying || codeVoid}
            autoFocus
            containerClassName="gap-2"
          >
            <InputOTPGroup className="gap-2">
              {Array.from({ length: CODE_LENGTH }, (_, i) => (
                <InputOTPSlot
                  key={i}
                  index={i}
                  className="h-12 w-11 rounded-md border text-lg font-semibold"
                  style={{
                    background: 'var(--surface)',
                    borderColor: error && !codeVoid ? 'rgba(239,83,80,.6)' : 'var(--border)',
                    color: 'var(--text)',
                  }}
                />
              ))}
            </InputOTPGroup>
          </InputOTP>
        </div>

        {expiresLeft !== null && !expired && (
          <p className="text-xs text-center" style={{ color: 'var(--muted)' }}>
            {t('auth.verify.expiresIn', { time: formatClock(expiresLeft) })}
          </p>
        )}

        <Button
          type="button"
          className="w-full"
          disabled={verifying || codeVoid || code.length !== CODE_LENGTH}
          onClick={() => submit(code)}
        >
          {verifying ? t('auth.verify.verifying') : t('auth.verify.submit')}
        </Button>

        <Button
          type="button"
          variant={resendHighlighted ? 'default' : 'outline'}
          className="w-full"
          disabled={resending || resendLeft > 0}
          onClick={handleResend}
        >
          {resendLeft > 0 ? t('auth.verify.resendIn', { n: resendLeft }) : t('auth.verify.resend')}
        </Button>
      </div>
    </AuthLayout>
  );
}
