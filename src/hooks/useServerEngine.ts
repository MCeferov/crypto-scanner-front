import { useEffect, useRef, useState } from 'react';
import type { EngineResult } from '../indicators/engine/engine';
import type { EngineSettings } from '../indicators/engine/settings';
import {
  calcSettingsParam, CLIENT_ENGINE_HASH, openEngineStream, type StreamEvent, type StreamState,
} from '../services/engineApi';

/**
 * Panel üçün server nəticəsi (SSE, yalnız təsdiqlənmiş şamlar).
 *
 * Server nəticəsi yalnız bu hallarda istifadə olunur:
 *   - serverin mühərrik imzası brauzerdəkinə bərabərdir (eyni hesablama kodu);
 *   - nəticə aktualdır (lagBars = 0);
 * əks halda `result = null` və panel brauzerdə hesablayır (ehtiyat yol).
 */
export type ServerEngineStatus =
  | 'off'          // söndürülüb / dəstəklənmir (FAST rejim, kripto deyil)
  | 'connecting'
  | 'live'         // axın açıqdır, nəticə aktualdır
  | 'reconnecting'
  | 'delayed'      // server yeni şamı hələ təsdiqləyə bilmir
  | 'mismatch'     // server mühərrik versiyası fərqlidir → brauzer
  | 'failed';      // axın açılmadı (məs. naməlum simvol) → brauzer

export interface ServerEngineState {
  status: ServerEngineStatus;
  result: EngineResult | null;
  /** Son nəticənin aid olduğu son təsdiqlənmiş şam */
  lastOpenTime: number | null;
  settingsHash: string | null;
  serverHash: string | null;
  latencyMs: number | null;
  /** Son yeni şam hadisəsinin vaxtı (brauzer saatı) */
  receivedAt: number | null;
  error: string | null;
}

const OFF: ServerEngineState = {
  status: 'off', result: null, lastOpenTime: null, settingsHash: null, serverHash: null, latencyMs: null, receivedAt: null, error: null,
};

export function useServerEngine(symbol: string | null, tf: string, settings: EngineSettings, enabled: boolean): ServerEngineState {
  const [state, setState] = useState<ServerEngineState>(OFF);
  // Yalnız hesablama parametrləri axını yenidən açır (UI sahələri yox)
  const key = enabled && symbol ? `${symbol}|${tf}|${calcSettingsParam(settings)}` : '';
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    if (!key || !symbol) {
      setState(OFF);
      return;
    }
    setState({ ...OFF, status: 'connecting' });
    let disposed = false;
    // Parametr sürüşdürücüsü kimi tez-tez dəyişikliklərdə hər addımda qoşulma açılmasın
    let handle: { close(): void } | null = null;
    const t = setTimeout(() => {
      handle = openEngineStream(symbol, tf, settingsRef.current, onEvent, onState);
    }, 400);

    function onEvent(e: StreamEvent) {
      if (disposed) return;
      if (e.type === 'snapshot' || e.type === 'bar') {
        const d = e.data;
        if (d.engine.hash !== CLIENT_ENGINE_HASH) {
          setState(s => ({ ...s, status: 'mismatch', result: null, serverHash: d.engine.hash }));
          return;
        }
        const stale = d.input.lagBars > 0 || !!d.live?.stale;
        setState(s => ({
          status: stale ? 'delayed' : 'live',
          // Köhnə nəticə yeni kimi göstərilmir — brauzer hesablaması qalır
          result: stale ? s.result : d.result,
          lastOpenTime: stale ? s.lastOpenTime : d.input.lastOpenTime,
          settingsHash: d.settingsHash,
          serverHash: d.engine.hash,
          latencyMs: d.live?.latencyFromCloseMs ?? s.latencyMs,
          receivedAt: Date.now(),
          error: null,
        }));
      } else if (e.type === 'status') {
        if (e.stream === 'delayed' || e.stream === 'inconsistent') setState(s => ({ ...s, status: 'delayed' }));
        else if (e.stream === 'reconnecting') setState(s => ({ ...s, status: s.result ? 'reconnecting' : s.status }));
        else if (e.stream === 'connected') setState(s => (s.status === 'reconnecting' ? { ...s, status: 'live' } : s));
      }
    }

    function onState(st: StreamState, info?: { status?: number; error?: string }) {
      if (disposed) return;
      if (st === 'reconnecting') setState(s => ({ ...s, status: 'reconnecting' }));
      else if (st === 'failed') setState(s => ({ ...s, status: 'failed', result: null, error: info?.error ?? `HTTP ${info?.status ?? '?'}` }));
    }

    return () => {
      disposed = true;
      clearTimeout(t);
      handle?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return state;
}
