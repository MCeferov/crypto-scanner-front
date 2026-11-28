import type { AssetType } from '../types/asset';
import { apiUrl } from './apiBase';

/**
 * 4x4 Trend — backend cavabının tipləri.
 *
 * Bütün hesablama backend-dədir (GET /api/indicators/trend4x4). Bu fayl yalnız
 * məlumatı gətirir; heç bir indikator riyaziyyatı frontend-də təkrarlanmır.
 */
export type TrendDir = 1 | -1;
/** 1 = hər iki xətt bullish, -1 = bearish, 0 = ziddiyyət */
export type TrendState = 1 | -1 | 0;

export interface Trend4x4Point {
  /** Şamın openTime-ı, ms */
  time: number;
  value: number;
  trend: TrendDir;
}

export interface Trend4x4Signal {
  time: number;
  type: 'BUY' | 'SELL';
  price: number;
}

export interface Trend4x4MtfEntry {
  interval: string;
  fast: TrendDir | null;
  slow: TrendDir | null;
  state: TrendState | null;
}

export interface Trend4x4Data {
  symbol: string;
  type: AssetType;
  interval: string;
  generatedAt: number;
  params: {
    fast: { period: number; multiplier: number };
    slow: { period: number; multiplier: number };
  };
  lines: { fast: Trend4x4Point[]; slow: Trend4x4Point[] };
  signals: Trend4x4Signal[];
  current: {
    fast: TrendDir;
    slow: TrendDir;
    state: TrendState;
    lastSignal: Trend4x4Signal | null;
  } | null;
  mtf: Trend4x4MtfEntry[];
}

export async function getTrend4x4(
  type: AssetType,
  symbol: string,
  interval: string,
  limit: number,
  signal?: AbortSignal,
): Promise<Trend4x4Data> {
  const qs = new URLSearchParams({ type, symbol, interval, limit: String(limit) });
  const res = await fetch(apiUrl(`/api/indicators/trend4x4?${qs}`), { signal });
  if (res.status === 429) throw new Error('Too many requests — try again shortly');
  if (!res.ok) throw new Error(`4x4 Trend failed: ${res.status}`);
  const json = await res.json() as { data?: Trend4x4Data };
  if (!json.data) throw new Error('4x4 Trend: empty response');
  return json.data;
}
