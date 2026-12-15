/**
 * Engine parametrlərinin server profili ilə sinxronu (cihazlar arası).
 *
 * - Daxil olanda: serverdə profil varsa o tətbiq olunur (başqa cihazdakı son
 *   vəziyyət); yoxdursa bu cihazın parametrləri profil kimi yazılır.
 * - Lokal dəyişiklik → 1.5 s sonra PUT (optimistik versiya ilə).
 * - 409 (başqa cihaz arada yazıb) → serverdəki vəziyyət qəbul edilir.
 * - Server əlçatmazdırsa localStorage işləməyə davam edir; növbəti dəyişiklikdə
 *   yenidən cəhd olunur.
 *
 * Hesablama dəyişmir: server də eyni sanitizeSettings-dən keçirir.
 */
import { useSyncExternalStore } from 'react';
import { getEngineSettings, setEngineSettings, subscribeEngineSettings } from './store';
import type { EngineSettings } from './settings';
import { EngineApiError, getEngineProfile, putEngineProfile, type EngineProfile } from '../../services/engineApi';

export type SyncState = 'off' | 'loading' | 'synced' | 'saving' | 'error';

interface SyncSnapshot {
  state: SyncState;
  version: number;
  updatedAt: string | null;
  message: string | null;
}

let snap: SyncSnapshot = { state: 'off', version: 0, updatedAt: null, message: null };
const listeners = new Set<() => void>();
const emit = (patch: Partial<SyncSnapshot>) => {
  snap = { ...snap, ...patch };
  listeners.forEach(l => l());
};

export function useEngineSettingsSync(): SyncSnapshot {
  return useSyncExternalStore(
    fn => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    () => snap,
    () => snap,
  );
}

let activeUser: string | null = null;
let unsubscribe: (() => void) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
/** Serverdən gələn dəyəri tətbiq edərkən — yenidən PUT etmə */
let applyingRemote = false;
let lastSent = '';
let generation = 0;

const SAVE_DELAY_MS = 1500;

function presetOf(s: EngineSettings): EngineProfile['preset'] {
  return s.execMode;
}

function applyRemote(p: EngineProfile): void {
  applyingRemote = true;
  try {
    setEngineSettings(p.settings);
  } finally {
    applyingRemote = false;
  }
  lastSent = JSON.stringify(getEngineSettings());
  emit({ state: 'synced', version: p.version, updatedAt: p.updatedAt, message: null });
}

async function save(gen: number): Promise<void> {
  if (gen !== generation) return;
  const current = getEngineSettings();
  const json = JSON.stringify(current);
  if (json === lastSent) return;
  emit({ state: 'saving' });
  try {
    const p = await putEngineProfile(current, presetOf(current), snap.version);
    if (gen !== generation) return;
    lastSent = JSON.stringify(p.settings);
    emit({ state: 'synced', version: p.version, updatedAt: p.updatedAt, message: null });
    // Arada yenə dəyişibsə növbəti saxlama
    if (JSON.stringify(getEngineSettings()) !== lastSent) schedule();
  } catch (err) {
    if (gen !== generation) return;
    if (err instanceof EngineApiError && err.status === 409) {
      const current409 = (err.body as { current?: EngineProfile } | undefined)?.current;
      if (current409) {
        applyRemote(current409);
        emit({ message: 'Parametrlər başqa cihazda dəyişdirilib — son versiya yükləndi.' });
        return;
      }
    }
    emit({ state: 'error', message: err instanceof EngineApiError && err.status === 400 ? 'Parametrlər server tərəfindən qəbul edilmədi' : 'Parametrlər serverə yazıla bilmədi — bu cihazda saxlanılır' });
  }
}

function schedule(): void {
  if (timer) clearTimeout(timer);
  const gen = generation;
  timer = setTimeout(() => { void save(gen); }, SAVE_DELAY_MS);
}

/** AuthContext istifadəçisi dəyişəndə çağırılır (null = çıxış) */
export async function startEngineSettingsSync(userId: string | null): Promise<void> {
  if (userId === activeUser) return;
  generation++;
  const gen = generation;
  activeUser = userId;
  unsubscribe?.();
  unsubscribe = null;
  if (timer) clearTimeout(timer);
  timer = null;
  if (!userId) {
    emit({ state: 'off', version: 0, updatedAt: null, message: null });
    return;
  }
  emit({ state: 'loading', message: null });
  try {
    const p = await getEngineProfile();
    if (gen !== generation) return;
    if (p.exists) {
      applyRemote(p);
    } else {
      emit({ version: 0 });
      lastSent = '';
      await save(gen);
    }
  } catch {
    if (gen !== generation) return;
    emit({ state: 'error', message: 'Server profili yüklənmədi — parametrlər bu cihazda saxlanılır' });
  }
  if (gen !== generation) return;
  unsubscribe = subscribeEngineSettings(() => {
    if (!applyingRemote) schedule();
  });
}
