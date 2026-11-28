import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  LineSeries,
  LineStyle,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type LineData,
  type SeriesMarker,
  type Time,
  type WhitespaceData,
} from 'lightweight-charts';
import type { AssetType } from '../types/asset';
import { getTrend4x4, type Trend4x4Data, type Trend4x4Point } from '../services/trend4x4Api';
import { toChartTime } from '../utils/chartSeries';

/**
 * 4x4 Trend overlay.
 *
 * Məlumat tam olaraq backend-dən gəlir (xətlər, siqnallar, MTF cədvəli) — bu
 * hook yalnız onu lightweight-charts seriyalarına çevirir. Yenidən hesablama
 * yoxdur; yenilənmə üçün backend-dən təzə nəticə istənir:
 *  - chart açılanda / simvol və ya timeframe dəyişəndə,
 *  - şam bağlananda (crypto: Binance WebSocket `closedBarSeq` sayğacı),
 *  - non-crypto aktivlərdə WebSocket yoxdur — periodik poll.
 *
 * Seriyalar useTradingChart-ın yenidən qurduğu şam seriyasından asılı deyil:
 * marker-lər öz görünməz seriyasına bağlanır, ona görə indikator/tema
 * dəyişikliyində itmir.
 */

export type Trend4x4Status = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export const TREND4X4_COLORS = {
  fastBull: '#26a69a',
  fastBear: '#ef5350',
  slowBull: '#2962ff',
  slowBear: '#ff9800',
  buy: '#00c853',
  sell: '#ff1744',
} as const;

/** WebSocket-i olmayan aktivlər (Yahoo) üçün yenilənmə intervalı */
const NON_CRYPTO_POLL_MS = 5 * 60_000;

interface UseTrend4x4Options {
  chartRef: RefObject<IChartApi | null>;
  symbol: string;
  type: AssetType;
  /** Backend interval açarı (1m, 5m, ... 1w) */
  interval: string;
  limit: number;
  enabled: boolean;
  showSignals: boolean;
  /** Hər bağlanmış şamda artan sayğac — yeni nəticə istəmək üçün */
  closedBarSeq: number;
}

/**
 * Trend dəyişən barda xətti qırır (whitespace) — əks halda dəstək səviyyəsindən
 * müqavimət səviyyəsinə şaquli "körpü" çəkilərdi.
 */
function toLineData(
  points: Trend4x4Point[],
  bull: string,
  bear: string,
): (LineData<Time> | WhitespaceData<Time>)[] {
  const out: (LineData<Time> | WhitespaceData<Time>)[] = [];
  let prev: Trend4x4Point | null = null;
  for (const p of points) {
    const time = toChartTime(p.time);
    if (prev && prev.trend !== p.trend) out.push({ time });
    else out.push({ time, value: p.value, color: p.trend === 1 ? bull : bear });
    prev = p;
  }
  return out;
}

export function useTrend4x4({
  chartRef, symbol, type, interval, limit, enabled, showSignals, closedBarSeq,
}: UseTrend4x4Options) {
  const [status, setStatus] = useState<Trend4x4Status>('idle');
  const [data, setData] = useState<Trend4x4Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);

  const fastRef = useRef<ISeriesApi<'Line'> | null>(null);
  const slowRef = useRef<ISeriesApi<'Line'> | null>(null);
  const markerHostRef = useRef<ISeriesApi<'Line'> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  /** Hansı (simvol, tip, interval) üçün məlumat yüklənib — köhnə TF xətti qalmasın */
  const loadedKeyRef = useRef<string | null>(null);

  const removeSeries = useCallback(() => {
    const chart = chartRef.current;
    try { markersRef.current?.detach(); } catch { /* chart artıq silinib */ }
    markersRef.current = null;
    for (const ref of [fastRef, slowRef, markerHostRef]) {
      if (ref.current && chart) {
        try { chart.removeSeries(ref.current); } catch { /* artıq silinib */ }
      }
      ref.current = null;
    }
  }, [chartRef]);

  const key = `${type}:${symbol}:${interval}`;

  // ── Fetch ────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!enabled || !symbol) {
      setStatus('idle');
      setError(null);
      return;
    }

    const isNewKey = loadedKeyRef.current !== key;
    if (isNewKey) {
      // Timeframe/simvol dəyişdi — köhnə xətləri dərhal sil, loading göstər
      setData(null);
      setStatus('loading');
    }
    setError(null);

    const ctrl = new AbortController();
    getTrend4x4(type, symbol, interval, limit, ctrl.signal)
      .then(result => {
        if (ctrl.signal.aborted) return;
        loadedKeyRef.current = key;
        setData(result);
        setStatus(result.lines.fast.length === 0 && result.lines.slow.length === 0 ? 'empty' : 'ready');
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        setError(err instanceof Error ? err.message : '4x4 Trend unavailable');
        // Yeniləmə uğursuz olsa köhnə (eyni TF) məlumat ekranda qalır
        setStatus('error');
      });

    return () => ctrl.abort();
    // closedBarSeq / retrySeq yalnız yenidən sorğu tetikləyir
  }, [enabled, key, type, symbol, interval, limit, closedBarSeq, retrySeq]);

  // Non-crypto: WebSocket yoxdur, ona görə periodik yeniləmə
  useEffect(() => {
    if (!enabled || type === 'crypto') return;
    const id = setInterval(() => setRetrySeq(n => n + 1), NON_CRYPTO_POLL_MS);
    return () => clearInterval(id);
  }, [enabled, type]);

  // ── Draw ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !enabled || !data || loadedKeyRef.current !== key) {
      removeSeries();
      return;
    }

    if (!slowRef.current) {
      slowRef.current = chart.addSeries(LineSeries, {
        lineWidth: 3,
        lineStyle: LineStyle.Solid,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        title: '',
      }, 0);
    }
    if (!fastRef.current) {
      fastRef.current = chart.addSeries(LineSeries, {
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        title: '',
      }, 0);
    }
    slowRef.current.setData(toLineData(data.lines.slow, TREND4X4_COLORS.slowBull, TREND4X4_COLORS.slowBear));
    fastRef.current.setData(toLineData(data.lines.fast, TREND4X4_COLORS.fastBull, TREND4X4_COLORS.fastBear));

    // Marker-lər görünməz köməkçi seriyaya bağlanır: əsas şam seriyası hər
    // indikator dəyişikliyində yenidən yaradılır və öz marker-lərini itirir.
    try { markersRef.current?.detach(); } catch { /* */ }
    markersRef.current = null;
    if (showSignals && data.signals.length > 0) {
      if (!markerHostRef.current) {
        markerHostRef.current = chart.addSeries(LineSeries, {
          lineVisible: false,
          pointMarkersVisible: false,
          crosshairMarkerVisible: false,
          priceLineVisible: false,
          lastValueVisible: false,
          title: '',
        }, 0);
      }
      markerHostRef.current.setData(
        data.signals.map(sig => ({ time: toChartTime(sig.time), value: sig.price })),
      );
      const markers: SeriesMarker<Time>[] = data.signals.map(sig => (
        sig.type === 'BUY'
          ? { time: toChartTime(sig.time), position: 'atPriceTop', price: sig.price, shape: 'arrowUp', color: TREND4X4_COLORS.buy, text: 'BUY' }
          : { time: toChartTime(sig.time), position: 'atPriceBottom', price: sig.price, shape: 'arrowDown', color: TREND4X4_COLORS.sell, text: 'SELL' }
      ));
      markersRef.current = createSeriesMarkers(markerHostRef.current, markers);
    } else if (markerHostRef.current) {
      try { chart.removeSeries(markerHostRef.current); } catch { /* */ }
      markerHostRef.current = null;
    }
  }, [chartRef, enabled, data, key, showSignals, removeSeries]);

  // Unmount — chart özü də silinə bilər, removeSeries təhlükəsizdir
  useEffect(() => () => removeSeries(), [removeSeries]);

  const retry = useCallback(() => setRetrySeq(n => n + 1), []);

  return {
    status,
    error,
    /** Yalnız cari (simvol, interval) üçün olan məlumat */
    data: data && loadedKeyRef.current === key ? data : null,
    retry,
  };
}
