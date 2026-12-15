/**
 * Parametrlər üçün kiçik paylaşılan store — dashboard paneli və cədvəl skanı
 * eyni parametrlərlə işləsin (biri "balanced", digəri köhnə dəyərlə yox).
 */

import { useSyncExternalStore } from 'react';
import type { Kline } from '../../services/binanceApi';
import { loadSettings, saveSettings, sanitizeSettings, type EngineSettings } from './settings';
import { runEngine } from './engine';
import { closedOnly, isEngineTf, TF_MS } from './mtf';
import type { MarketState, SignalKind, StrategyKind, TradeStatus } from './types';

let current: EngineSettings = typeof localStorage !== 'undefined' ? loadSettings() : sanitizeSettings({});
const listeners = new Set<() => void>();

export function getEngineSettings(): EngineSettings {
  return current;
}

/** Parametr dəyişəndə artır — skan memo-su etibarsız olsun */
let settingsVersion = 0;

export function setEngineSettings(next: Partial<EngineSettings>): void {
  current = sanitizeSettings({ ...current, ...next });
  settingsVersion++;
  saveSettings(current);
  listeners.forEach(l => l());
}

export function subscribeEngineSettings(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function useEngineSettings(): [EngineSettings, (p: Partial<EngineSettings>) => void] {
  const s = useSyncExternalStore(subscribeEngineSettings, getEngineSettings, getEngineSettings);
  return [s, setEngineSettings];
}

/** Cədvəl üçün qısa nəticə */
export interface EngineSummary {
  tf: string;
  signal: SignalKind | null;
  signalBarsAgo: number;
  signalScore: number;
  longScore: number;
  shortScore: number;
  strategy: StrategyKind | 'none';
  state: MarketState;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  rr: number | null;
  tradeStatus: TradeStatus | null;
}

const SCAN_MAX_BARS = 1000;
const RECENT_BARS = 3;

/**
 * Cədvəl skanı: yalnız bağlanmış şamlar (SAFE), backtest statistikası
 * olmadan. Detal panelindəki ilə eyni runEngine istifadə olunur.
 */
/**
 * Memo: nəticə yalnız bağlanmış şamlardan asılıdır, ona görə yeni şam
 * bağlanmayıbsa (və parametrlər dəyişməyibsə) mühərrik yenidən işlədilmir.
 * Açar — əsas TF massivi (WeakMap: massiv atılanda nəticə də atılır).
 */
const memo = new WeakMap<Kline[], { sig: string; value: EngineSummary | null }>();

function lastClosedOpen(arr: Kline[] | undefined, now: number): number {
  if (!arr?.length) return 0;
  const last = arr[arr.length - 1];
  if (last.closeTime <= now) return last.openTime;
  return arr.length > 1 ? arr[arr.length - 2].openTime : 0;
}

export function summarizeEngine(klineMap: Record<string, Kline[]>, tf: string): EngineSummary | null {
  const raw = klineMap[tf];
  if (!raw) return null;
  const now = Date.now();
  let sig = `${settingsVersion}|${tf}|${raw.length}`;
  for (const k of Object.keys(klineMap).sort()) sig += `|${k}:${lastClosedOpen(klineMap[k], now)}`;
  const hit = memo.get(raw);
  if (hit && hit.sig === sig) return hit.value;
  const value = summarizeEngineUncached(klineMap, tf);
  memo.set(raw, { sig, value });
  return value;
}

function summarizeEngineUncached(klineMap: Record<string, Kline[]>, tf: string): EngineSummary | null {
  if (!isEngineTf(tf)) return null;
  const raw = klineMap[tf];
  if (!raw || raw.length < 120) return null;
  const closed = closedOnly(raw, Date.now(), TF_MS[tf]);
  const klines = closed.length > SCAN_MAX_BARS ? closed.slice(-SCAN_MAX_BARS) : closed;
  const res = runEngine({ klines, tf, htf: klineMap, settings: current, light: true });
  if (!res.ok || !res.state) return null;
  const last = res.bars - 1;
  const sig = [...res.signals].reverse().find(s => last - s.bar < RECENT_BARS) ?? null;
  const plan = res.openTrade?.plan ?? sig?.plan ?? null;
  return {
    tf,
    signal: sig?.kind ?? null,
    signalBarsAgo: sig ? last - sig.bar : 0,
    signalScore: sig?.score ?? 0,
    longScore: Math.round(res.state.longScore),
    shortScore: Math.round(res.state.shortScore),
    strategy: res.state.strategy,
    state: res.state.regime.state,
    stopLoss: plan?.stopLoss ?? null,
    tp1: plan?.tp[0] ?? null,
    tp2: plan?.tp[1] ?? null,
    rr: plan ? plan.effectiveRr : null,
    tradeStatus: res.openTrade?.status ?? null,
  };
}
