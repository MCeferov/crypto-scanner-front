/**
 * Trading Engine server API (cryptoanalyze.az backend, /api/engine/*).
 *
 * Server nəticələri yalnız TƏSDİQLƏNMİŞ (bağlanmış) şamlarla hesablanır və
 * brauzerdəki ilə eyni mühərrik kodu ilə (engine.hash = __ENGINE_HASH__).
 * Hər yerdə brauzer hesablaması ehtiyat yol kimi qalır.
 */
import { API_BASE } from './apiBase';
import { getStoredToken } from './authApi';
import type { EngineResult } from '../indicators/engine/engine';
import type { EngineSettings } from '../indicators/engine/settings';
import type { EngineSummary } from '../indicators/engine/summary';
import type { SplitStats, Stats, TradeRecord } from '../indicators/engine/stats';

export const CLIENT_ENGINE_HASH: string = __ENGINE_HASH__;

/** Serverin siqnal jurnalına yazdığı tarixçə pəncərəsi (backend SIGNAL_LOG_LIMIT) — panel də bunu istifadə edir */
export const SERVER_PANEL_LIMIT = 1500;

export class EngineApiError extends Error {
  constructor(message: string, readonly status: number, readonly body?: unknown) {
    super(message);
    this.name = 'EngineApiError';
  }
}

function authHeaders(json = false): Headers {
  const h = new Headers();
  const token = getStoredToken();
  if (token) h.set('Authorization', `Bearer ${token}`);
  if (json) h.set('Content-Type', 'application/json');
  return h;
}

/**
 * JSON Infinity-ni saxlaya bilmir (null olur). Mühərrikdə yeganə sonsuz çıxış
 * profitFactor-dur (zərərsiz dövr: grossProfit > 0, grossLoss = 0) — geri qaytar.
 */
export function reviveEngineJson<T>(v: T): T {
  if (Array.isArray(v)) {
    for (const x of v) reviveEngineJson(x);
  } else if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    for (const k of Object.keys(o)) {
      if (k === 'profitFactor' && o[k] === null) o[k] = (o.grossProfit as number) > 0 ? Infinity : 0;
      else if (o[k] && typeof o[k] === 'object') reviveEngineJson(o[k]);
    }
  }
  return v;
}

async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${API_BASE}/api/engine${path}`, {
    method,
    headers: authHeaders(body !== undefined),
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try { data = await res.json(); } catch { /* boş cavab */ }
  if (!res.ok) {
    const msg = (data as { error?: string; message?: string } | null)?.error
      ?? (data as { message?: string } | null)?.message ?? `HTTP ${res.status}`;
    throw new EngineApiError(msg, res.status, data);
  }
  return reviveEngineJson((data as { data: T }).data);
}

// ── Parametrlər ──

/** Serverin hesablama sxemi yalnız bu sahələri qəbul edir — UI sahələri göndərilmir */
const UI_ONLY_KEYS = ['repaintMode', 'alertsEnabled', 'browserNotifications', 'alertTypes', 'panelSide', 'compact', 'chartMarkers'] as const;

export function calcSettingsOf(s: EngineSettings): Partial<EngineSettings> {
  const out: Record<string, unknown> = { ...s };
  for (const k of UI_ONLY_KEYS) delete out[k];
  return out as Partial<EngineSettings>;
}

/** Sabit açar sırası — eyni parametrlər eyni sorğu URL-i (server keşi + kanal paylaşımı) */
export function calcSettingsParam(s: EngineSettings): string {
  const c = calcSettingsOf(s) as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(c).sort()) {
    const v = c[k];
    sorted[k] = k === 'weights' && v && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v as object).sort(([a], [b]) => a.localeCompare(b)))
      : v;
  }
  return JSON.stringify(sorted);
}

export interface EngineProfile {
  exists: boolean;
  preset: 'aggressive' | 'balanced' | 'conservative' | 'custom';
  settings: EngineSettings;
  version: number;
  updatedAt: string | null;
  settingsHash: string;
  engineHash: string;
}

export const getEngineProfile = () => call<EngineProfile>('GET', '/settings');

export function putEngineProfile(settings: EngineSettings, preset: EngineProfile['preset'], version?: number): Promise<EngineProfile> {
  return call<EngineProfile>('PUT', '/settings', { preset, settings, ...(version !== undefined ? { version } : {}) });
}

export const deleteEngineProfile = () => call<void>('DELETE', '/settings');

// ── Analiz (bir dəfəlik) ──

export interface ServerAnalysis {
  engine: { hash: string };
  symbol: string;
  tf: string;
  generatedAt: number;
  mode: 'confirmed-closed-bars';
  input: {
    bars: number;
    lastOpenTime: number | null;
    lastCloseTime: number | null;
    lagBars: number;
    inputHash: string;
    htfMissing: string[];
  };
  settings: EngineSettings;
  settingsHash: string;
  result: EngineResult;
  live?: { kind: 'snapshot' | 'bar' | 'catch-up'; stale?: boolean; crossCheck?: boolean; latencyFromCloseMs?: number | null };
}

function engineQuery(symbol: string, tf: string, settings: EngineSettings, limit = SERVER_PANEL_LIMIT): string {
  const q = new URLSearchParams({ symbol, interval: tf, limit: String(limit), settings: calcSettingsParam(settings) });
  return q.toString();
}

export const analyzeOnServer = (symbol: string, tf: string, settings: EngineSettings, signal?: AbortSignal) =>
  call<ServerAnalysis>('GET', `/analyze?${engineQuery(symbol, tf, settings)}`, undefined, signal);

// ── Canlı axın (SSE) ──

export type StreamEvent =
  | { type: 'ready'; channel: string }
  | { type: 'snapshot' | 'bar'; data: ServerAnalysis }
  | { type: 'alert'; symbol: string; tf: string; barOpen: number; late: boolean; alert: { type: string; key: string; text: string }; signal: EngineResult['signals'][number] | null }
  | { type: 'status'; stream: string; reconnected?: boolean; [k: string]: unknown };

export type StreamState = 'connecting' | 'open' | 'reconnecting' | 'closed' | 'failed';

export interface StreamHandle {
  close(): void;
}

/**
 * fetch əsaslı SSE (EventSource Authorization başlığı göndərə bilmir).
 * Kəsilsə eksponensial gecikmə ilə yenidən qoşulur; 4xx (400/401/403/404) —
 * dayandırır (yenidən cəhd mənasızdır), 429/503 — gözləyib yenidən.
 */
export function openEngineStream(
  symbol: string,
  tf: string,
  settings: EngineSettings,
  onEvent: (e: StreamEvent) => void,
  onState: (s: StreamState, info?: { status?: number; error?: string }) => void,
): StreamHandle {
  const url = `${API_BASE}/api/engine/stream?${engineQuery(symbol, tf, settings)}`;
  let stopped = false;
  let ac: AbortController | null = null;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const schedule = (ms: number) => {
    if (stopped) return;
    onState('reconnecting');
    timer = setTimeout(() => { void connect(); }, ms);
  };
  const backoff = () => Math.min(30_000, 1_000 * 2 ** Math.min(attempt++, 5)) + Math.random() * 500;

  const connect = async () => {
    if (stopped) return;
    ac = new AbortController();
    onState(attempt === 0 ? 'connecting' : 'reconnecting');
    let res: Response;
    try {
      res = await fetch(url, { headers: authHeaders(), signal: ac.signal, cache: 'no-store' });
    } catch {
      if (!stopped) schedule(backoff());
      return;
    }
    if (!res.ok || !res.body) {
      let error: string | undefined;
      try { error = ((await res.json()) as { error?: string }).error; } catch { /* ignore */ }
      if ([429, 502, 503].includes(res.status)) {
        const ra = Number(res.headers.get('Retry-After'));
        schedule(Number.isFinite(ra) && ra > 0 ? ra * 1000 : backoff());
      } else {
        stopped = true;
        onState('failed', { status: res.status, error });
      }
      return;
    }
    attempt = 0;
    onState('open');
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const data = chunk.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n');
          if (!data) continue; // ": ping" şərhləri
          let ev: StreamEvent;
          try { ev = reviveEngineJson(JSON.parse(data) as StreamEvent); } catch { continue; /* korlanmış hadisə — at */ }
          onEvent(ev);
        }
      }
    } catch { /* şəbəkə kəsildi və ya abort */ }
    if (!stopped) schedule(backoff());
  };

  void connect();
  return {
    close() {
      stopped = true;
      if (timer) clearTimeout(timer);
      ac?.abort();
      onState('closed');
    },
  };
}

// ── Siqnal jurnalı ──

export interface LoggedSignal {
  id: string;
  symbol: string;
  tf: string;
  barTime: number;
  kind: 'EARLY_LONG' | 'CONFIRMED_LONG' | 'EARLY_SHORT' | 'CONFIRMED_SHORT';
  side: 'long' | 'short';
  early: boolean;
  score: number;
  grade: string | null;
  entry: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  rr: number | null;
  strategy: string;
  regime: string;
  preset: string;
  settingsHash: string;
  engineHash: string;
  source: 'live' | 'catch-up' | 'late';
  createdAt: number;
  mine: boolean;
}

export interface SignalPage {
  items: LoggedSignal[];
  nextCursor: string | null;
  settingsHash: string | null;
}

export function listServerSignals(q: {
  symbol?: string; interval?: string; settingsHash?: string; mine?: boolean; side?: 'long' | 'short';
  confirmed?: boolean; cursor?: string | null; limit?: number;
}): Promise<SignalPage> {
  const p = new URLSearchParams();
  if (q.symbol) p.set('symbol', q.symbol);
  if (q.interval) p.set('interval', q.interval);
  if (q.settingsHash) p.set('settingsHash', q.settingsHash);
  if (q.mine) p.set('mine', '1');
  if (q.side) p.set('side', q.side);
  if (q.confirmed) p.set('confirmed', '1');
  if (q.cursor) p.set('cursor', q.cursor);
  p.set('limit', String(q.limit ?? 20));
  return call<SignalPage>('GET', `/signals?${p.toString()}`);
}

// ── Backtest ──

export type BacktestStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface BacktestRunInfo {
  id: string;
  symbol: string;
  tf: string;
  bars: number;
  preset: string;
  settingsHash: string;
  engineHash: string;
  status: BacktestStatus;
  progress: number;
  error: string | null;
  fromTime: string | null;
  toTime: string | null;
  barsUsed: number | null;
  tradesTotal: number | null;
  signalsTotal: number | null;
  durationMs: number | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface BacktestRunFull extends BacktestRunInfo {
  settings: EngineSettings;
  inputHash: string | null;
  stats: Stats | null;
  split: SplitStats | null;
  trades: TradeRecord[] | null;
}

export const createServerBacktest = (symbol: string, tf: string, bars: number, settings: EngineSettings) =>
  call<{ id: string; status: BacktestStatus }>('POST', '/backtests', { symbol, interval: tf, bars, settings: calcSettingsOf(settings) });

export const listServerBacktests = (cursor?: string | null) =>
  call<{ items: BacktestRunInfo[]; nextCursor: string | null }>('GET', `/backtests?limit=10${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);

export const getServerBacktest = (id: string) => call<BacktestRunFull>('GET', `/backtests/${encodeURIComponent(id)}`);

export const cancelServerBacktest = (id: string) => call<unknown>('DELETE', `/backtests/${encodeURIComponent(id)}`);

// ── Email bildirişləri ──

export const ALERT_SIGNAL_KINDS = ['EARLY_LONG', 'CONFIRMED_LONG', 'EARLY_SHORT', 'CONFIRMED_SHORT'] as const;
export type AlertSignalKind = (typeof ALERT_SIGNAL_KINDS)[number];

export interface AlertSubscription {
  id: string;
  symbol: string;
  tf: string;
  kinds: AlertSignalKind[];
  minScore: number;
  preset: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export const listAlertSubscriptions = () =>
  call<{ items: AlertSubscription[]; emailVerified: boolean }>('GET', '/alerts');

export const createAlertSubscription = (symbol: string, tf: string, kinds: AlertSignalKind[], minScore: number, settings: EngineSettings) =>
  call<AlertSubscription>('POST', '/alerts', { symbol, interval: tf, kinds, minScore, settings: calcSettingsOf(settings) });

export const updateAlertSubscription = (id: string, patch: { enabled?: boolean; kinds?: AlertSignalKind[]; minScore?: number }) =>
  call<AlertSubscription>('PATCH', `/alerts/${encodeURIComponent(id)}`, patch);

export const deleteAlertSubscription = (id: string) => call<void>('DELETE', `/alerts/${encodeURIComponent(id)}`);

// ── Cədvəl xülasəsi ──

export const SUMMARY_BATCH = 40;

export interface ServerSummaryItem {
  symbol: string;
  summary: EngineSummary | null;
  error?: string;
}

export function fetchServerSummaries(symbols: string[], tf: string, settings: EngineSettings, signal?: AbortSignal) {
  const q = new URLSearchParams({ interval: tf, symbols: symbols.join(','), settings: calcSettingsParam(settings) });
  return call<{ tf: string; engineHash: string; items: ServerSummaryItem[] }>('GET', `/summary?${q.toString()}`, undefined, signal);
}
