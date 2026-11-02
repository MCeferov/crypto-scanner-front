const KEY = 'pending_verification';

export interface PendingVerification {
  email: string;
  /** epoch ms until which "resend" stays disabled */
  resendAt: number;
  /** epoch ms when the current code expires (0 = unknown) */
  expiresAt: number;
  /** show the "a new code was sent" notice on arrival (login → 403) */
  notice?: boolean;
}

/** Only the email survives a reload — never the password. */
export function getPending(): PendingVerification | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (typeof p?.email !== 'string' || !p.email) return null;
    return {
      email: p.email,
      resendAt: Number(p.resendAt) || 0,
      expiresAt: Number(p.expiresAt) || 0,
      notice: !!p.notice,
    };
  } catch {
    return null;
  }
}

export function setPending(p: PendingVerification): void {
  try { sessionStorage.setItem(KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

export function clearPending(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
}
