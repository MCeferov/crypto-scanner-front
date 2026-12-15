import { useEffect, useMemo, useRef, useState } from 'react';
import type { Kline } from '../services/binanceApi';
import { runEngine, type EngineResult } from '../indicators/engine/engine';
import { closedOnly, resampleKlines, TF_MS, type EngineTf } from '../indicators/engine/mtf';
import type { AlertType, EngineSettings } from '../indicators/engine/settings';
import { SIGNAL_LABELS, STRATEGY_LABELS, type SignalKind } from '../indicators/engine/types';
import { formatPrice } from '../utils/formatters';

/** Panel üçün maksimum şam — 3000 şamlıq qrafik seriyasında hesablama ağırlaşmasın */
const PANEL_MAX_BARS = 1500;

export interface LiveKline {
  interval: string;
  kline: Kline;
  isClosed: boolean;
}

export function klinesForTf(map: Record<string, Kline[]> | undefined, tf: EngineTf): Kline[] {
  if (!map) return [];
  if (tf === '3m' && !map['3m']) return map['1m'] ? resampleKlines(map['1m'], TF_MS['3m']) : [];
  return map[tf] ?? [];
}

/** Keşin dəyişib-dəyişmədiyini ucuz yoxlamaq üçün imza */
export function klineSignature(map: Record<string, Kline[]> | undefined): string {
  if (!map) return '';
  return Object.keys(map).sort().map(k => {
    const arr = map[k];
    const last = arr?.[arr.length - 1];
    return `${k}:${arr?.length ?? 0}:${last?.openTime ?? 0}:${last?.close ?? 0}`;
  }).join('|');
}

export function useEngineRun(
  klineMap: Record<string, Kline[]> | undefined,
  tf: EngineTf,
  settings: EngineSettings,
  live: LiveKline | null,
): EngineResult | null {
  const sig = klineSignature(klineMap);
  const fast = settings.repaintMode === 'fast';
  // SAFE rejimdə canlı tik-lər yenidən hesablama tələb etmir
  const liveKey = fast && live && live.interval === tf ? `${live.kline.openTime}:${live.kline.close}:${live.isClosed}` : '';

  return useMemo(() => {
    const base = klinesForTf(klineMap, tf);
    if (base.length < 100) return null;
    const now = Date.now();
    const closed = closedOnly(base, now, TF_MS[tf]);
    let klines = closed;
    let forming = false;
    if (fast && closed.length) {
      const lastClosed = closed[closed.length - 1];
      let formingBar: Kline | null = base.length > closed.length ? base[base.length - 1] : null;
      if (live && live.interval === tf && !live.isClosed && live.kline.openTime > lastClosed.openTime) {
        formingBar = live.kline;
      }
      if (formingBar && formingBar.openTime > lastClosed.openTime) {
        klines = [...closed, formingBar];
        forming = true;
      }
    }
    if (klines.length > PANEL_MAX_BARS) klines = klines.slice(-PANEL_MAX_BARS);
    return runEngine({ klines, tf, htf: klineMap, settings, lastBarForming: forming });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, tf, settings, liveKey]);
}

export interface AlertLogEntry {
  at: number;
  type: AlertType;
  text: string;
  fast: boolean;
}

const SEEN_KEY = 'engine:alerts:seen';
const SEEN_CAP = 400;

function loadSeen(): string[] {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[]; } catch { return []; }
}

const ALERT_TITLES: Record<AlertType, string> = {
  EARLY_LONG: 'EARLY LONG', CONFIRMED_LONG: 'CONFIRMED LONG',
  EARLY_SHORT: 'EARLY SHORT', CONFIRMED_SHORT: 'CONFIRMED SHORT',
  TP1_HIT: 'TP1 HIT', TP2_HIT: 'TP2 HIT', TP3_HIT: 'TP3 HIT',
  STOP_LOSS_HIT: 'STOP LOSS HIT', BREAK_EVEN: 'BREAK EVEN', TRAILING_STOP: 'TRAILING STOP',
  TREND_CHANGE: 'TREND CHANGE', REGIME_CHANGE: 'MARKET REGIME CHANGE',
};

/**
 * Alert sistemi — yalnız SON şamın hadisələri, hər biri unikal açarla bir
 * dəfə (localStorage-da saxlanır, səhifə yenilənəndə təkrar olunmur).
 * QEYD: alert-lər yalnız bu səhifə açıq olanda işləyir — server tərəfli
 * push bildiriş sistemi yoxdur.
 */
export function useEngineAlerts(
  result: EngineResult | null,
  symbol: string,
  settings: EngineSettings,
): AlertLogEntry[] {
  const [log, setLog] = useState<AlertLogEntry[]>([]);
  const seenRef = useRef<string[] | null>(null);

  useEffect(() => {
    if (!result?.ok || !result.state || !settings.alertsEnabled) return;
    if (!seenRef.current) seenRef.current = loadSeen();
    const seen = seenRef.current;
    const fresh: AlertLogEntry[] = [];
    const tfLabel = result.tf;
    const st = result.state;

    for (const a of result.lastBarAlerts) {
      if (!settings.alertTypes[a.type]) continue;
      const key = `${symbol}:${tfLabel}:${a.key}`;
      if (seen.includes(key)) continue;
      seen.push(key);

      const isFast = a.key.endsWith(':fast');
      let text = a.text;
      const sigKinds: AlertType[] = ['EARLY_LONG', 'CONFIRMED_LONG', 'EARLY_SHORT', 'CONFIRMED_SHORT'];
      if (sigKinds.includes(a.type)) {
        const sg = st.signal;
        const p = sg?.plan;
        text = [
          `${symbol} · ${tfLabel}`,
          SIGNAL_LABELS[a.type as SignalKind] + (isFast ? ' (FAST — şam bağlanmayıb, geri çəkilə bilər)' : ''),
          p ? `Entry ${formatPrice(p.entry)} · SL ${formatPrice(p.stopLoss)} · TP1 ${formatPrice(p.tp[0])} · TP2 ${formatPrice(p.tp[1])} · TP3 ${formatPrice(p.tp[2])}` : '',
          `Score ${sg?.score ?? Math.round(Math.max(st.longScore, st.shortScore))} · ${STRATEGY_LABELS[st.strategy]}`,
        ].filter(Boolean).join(' | ');
      } else if (!text) {
        const ot = result.openTrade;
        text = `${symbol} · ${tfLabel} | ${ALERT_TITLES[a.type]}${ot ? ` | Entry ${formatPrice(ot.record.entry)} · stop ${formatPrice(ot.stop)}` : ''}`;
      } else {
        text = `${symbol} · ${tfLabel} | ${text}`;
      }
      fresh.push({ at: Date.now(), type: a.type, text, fast: isFast });
    }
    if (!fresh.length) return;
    if (seen.length > SEEN_CAP) seen.splice(0, seen.length - SEEN_CAP);
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch { /* ignore */ }
    setLog(prev => [...fresh.reverse(), ...prev].slice(0, 30));

    if (settings.browserNotifications && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      for (const f of fresh) {
        try { new Notification(ALERT_TITLES[f.type], { body: f.text, tag: f.text }); } catch { /* ignore */ }
      }
    }
  }, [result, symbol, settings.alertsEnabled, settings.alertTypes, settings.browserNotifications]);

  return log;
}
