import { useEffect, useRef, useState, useCallback } from 'react';
import { useTheme } from 'next-themes';
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  AreaSeries,
  CrosshairMode,
  LineStyle,
  PriceScaleMode,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type MouseEventParams,
  type Time,
} from 'lightweight-charts';
import type { Kline } from '../services/binanceApi';
import { getChartKlines, CHART_KLINE_LIMIT } from '../services/klineBatchApi';
import { ChartKlineWebSocket } from '../services/chartWebSocket';
import {
  CHART_TIMEFRAMES,
  loadChartSettings,
  saveChartSettings,
  getChartTheme,
  type ChartAsset,
  type ChartThemeColors,
  type ChartTimeframe,
  type IndicatorSettings,
} from '../types/chart';
import { STUDIES, computeStudy } from '../indicators/library/studies';
import type { StudyPlot } from '../indicators/library/types';
import { computeAllChartSeries, displayKlinesForCandles, klinesToCloseLine, toChartTime } from '../utils/chartSeries';
import { computeConfluenceMarkers } from '../indicators/confluenceSignals';
import {
  computeComposite,
  compositeHistogram,
  compositeMarkers,
  type CompositeResult,
} from '../indicators/compositeSignal';
import { detectChartZones, type ChartZone } from '../indicators/chartZones';
import { detectChartPatterns, type ChartPattern } from '../indicators/patterns';

/** TradingView-style OHLCV legend payload (crosshair-follow, falls back to last bar). */
export interface ChartLegend {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  changePct: number;
}

type MainSeries = ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | ISeriesApi<'Area'>;

function buildChartOptions(theme: ChartThemeColors) {
  return {
    layout: {
      background: { color: theme.background },
      textColor: theme.text,
      fontFamily: "'Inter', sans-serif",
      fontSize: 11,
      attributionLogo: false,
    },
    grid: {
      vertLines: { color: theme.grid },
      horzLines: { color: theme.grid },
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: { color: theme.crosshair, width: 1 as const, style: 2 },
      horzLine: { color: theme.crosshair, width: 1 as const, style: 2 },
    },
    rightPriceScale: { borderColor: theme.border },
    timeScale: {
      borderColor: theme.border,
      timeVisible: true,
      secondsVisible: false,
      rightOffset: 8,
      barSpacing: 8,
      minBarSpacing: 2,
    },
    handleScroll: {
      mouseWheel: true,
      pressedMouseMove: true,
      horzTouchDrag: true,
      vertTouchDrag: false,
    },
    handleScale: {
      axisPressedMouseMove: true,
      mouseWheel: true,
      pinch: true,
    },
  };
}

const PANE_HEIGHTS = { main: 380, rsi: 100, macd: 100, stoch: 100 };

const LINE_STYLE: Record<'solid' | 'dashed' | 'dotted', LineStyle> = {
  solid: LineStyle.Solid,
  dashed: LineStyle.Dashed,
  dotted: LineStyle.Dotted,
};

/**
 * Həcm əsaslı indikatorlar (VWAP, MFI, OBV) yalnız həcmi olan aktivlərdə
 * mənalıdır. Yahoo forex kline-larında həcm həmişə 0-dır — belə halda
 * indikator sadəcə düz xətt çəkərdi, ona görə ümumiyyətlə çəkilmir.
 */
function hasRealVolume(klines: Kline[]): boolean {
  return klines.some(k => (k.volume ?? 0) > 0);
}

export function useTradingChart(
  asset: ChartAsset,
  initialTimeframe: ChartTimeframe = '1h',
  onKlinesLoaded?: (interval: string, klines: Kline[]) => void,
  /** Hər canlı şam yeniləməsi (formalaşan şam daxil) — FAST rejim üçün */
  onLiveKline?: (interval: string, kline: Kline, isClosed: boolean) => void,
  /** "Siqnal Cəmi" kompozit indikatoru — yalnız icazəli istifadəçidə hesablanır */
  compositeAllowed = false,
) {
  const { symbol, type } = asset;
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const chartTheme = getChartTheme(isDark);
  const chartThemeRef = useRef(chartTheme);
  chartThemeRef.current = chartTheme;

  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  const candleSeriesRef = useRef<MainSeries | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  /** ST ilə qiymət arasındakı TV-style area fill üçün overlay-ə ötürülən data */
  const stDataRef = useRef<{ time: number; value: number; trend: 1 | -1 }[]>([]);
  const rsiSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const macdHistRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const macdLineRef = useRef<ISeriesApi<'Line'> | null>(null);
  const macdSignalRef = useRef<ISeriesApi<'Line'> | null>(null);
  const stochKRef = useRef<ISeriesApi<'Line'> | null>(null);
  const stochDRef = useRef<ISeriesApi<'Line'> | null>(null);
  const signalMarkersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const compositeMarkersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const compositeAllowedRef = useRef(compositeAllowed);
  compositeAllowedRef.current = compositeAllowed;
  /** Siqnal Cəmi nəticəsi — statistika paneli üçün */
  const [composite, setComposite] = useState<CompositeResult | null>(null);

  const paneMapRef = useRef<{ rsi: number; macd: number; stoch: number }>({ rsi: -1, macd: -1, stoch: -1 });
  /** Registr indikatorlarının seriyaları — hər yenidən çəkilişdə tam silinir */
  const studySeriesRef = useRef<ISeriesApi<'Line' | 'Histogram'>[]>([]);

  const wsRef = useRef<ChartKlineWebSocket | null>(null);
  const klinesRef = useRef<Kline[]>([]);
  const settingsRef = useRef<IndicatorSettings>(loadChartSettings());

  const [timeframe, setTimeframe] = useState<ChartTimeframe>(initialTimeframe);
  const [settings, setSettings] = useState<IndicatorSettings>(loadChartSettings);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [legend, setLegend] = useState<ChartLegend | null>(null);
  const [logScale, setLogScale] = useState(false);
  /** Supertrend legend: cari dəyər + trend istiqaməti */
  const [stInfo, setStInfo] = useState<{ value: number; trend: 1 | -1 } | null>(null);
  /** Aktiv Supply/Demand zonaları (yalnız bağlanmış şamlardan) */
  const [zones, setZones] = useState<ChartZone[]>([]);
  /** Təsdiqlənmiş qrafik formasiyaları */
  const [patterns, setPatterns] = useState<ChartPattern[]>([]);
  /** Aktivin kline-larında real həcm varmı — forex-də olmur */
  const [hasVolume, setHasVolume] = useState(true);
  /**
   * Hər bağlanmış şamda (WebSocket `x: true`) artır. Backend-dən gələn
   * indikatorlar (4x4 Trend) bunu izləyib təzə nəticə istəyir.
   */
  const [closedBarSeq, setClosedBarSeq] = useState(0);
  const hoveringRef = useRef(false);

  settingsRef.current = settings;

  const legendFromKline = useCallback((k: Kline | undefined): ChartLegend | null => {
    if (!k) return null;
    return {
      open: k.open,
      high: k.high,
      low: k.low,
      close: k.close,
      volume: k.volume ?? null,
      changePct: k.open > 0 ? ((k.close - k.open) / k.open) * 100 : 0,
    };
  }, []);

  const getBinanceInterval = useCallback((tf: ChartTimeframe) => {
    return CHART_TIMEFRAMES.find(t => t.key === tf)?.binance ?? '1h';
  }, []);

  const removeSeriesSafe = useCallback((chart: IChartApi, ref: { current: ISeriesApi<'Line'> | ISeriesApi<'Histogram'> | ISeriesApi<'Candlestick'> | ISeriesApi<'Area'> | null }) => {
    if (ref.current) {
      try { chart.removeSeries(ref.current); } catch { /* */ }
      ref.current = null;
    }
  }, []);

  const clearIndicatorPanes = useCallback((chart: IChartApi) => {
    while (chart.panes().length > 1) {
      try { chart.removePane(chart.panes().length - 1); } catch { break; }
    }
    paneMapRef.current = { rsi: -1, macd: -1, stoch: -1 };
  }, []);

  /** Registr indikatorlarının bütün seriyalarını silir (overlay + panel) */
  const clearStudySeries = useCallback((chart: IChartApi) => {
    for (const series of studySeriesRef.current) {
      try { chart.removeSeries(series); } catch { /* onsuz da silinib */ }
    }
    studySeriesRef.current = [];
  }, []);

  /**
   * Bir StudyPlot-u verilmiş panelə çəkir.
   * `pointsOnly` xətti gizlədir və yalnız nöqtə qoyur (Parabolic SAR).
   */
  const drawStudyPlot = useCallback((
    chart: IChartApi,
    plot: StudyPlot,
    paneIndex: number,
    fixedRange?: { min: number; max: number },
  ) => {
    const common = {
      title: plot.title,
      priceLineVisible: false,
      lastValueVisible: false,
      ...(fixedRange
        ? { autoscaleInfoProvider: () => ({ priceRange: { minValue: fixedRange.min, maxValue: fixedRange.max } }) }
        : {}),
    };

    if (plot.type === 'histogram') {
      const series = chart.addSeries(HistogramSeries, { ...common, color: plot.color }, paneIndex);
      series.setData(plot.data);
      studySeriesRef.current.push(series);
      return series;
    }

    const series = chart.addSeries(LineSeries, {
      ...common,
      color: plot.color,
      lineWidth: plot.lineWidth ?? 2,
      lineStyle: LINE_STYLE[plot.lineStyle ?? 'solid'],
      lineVisible: !plot.pointsOnly,
      pointMarkersVisible: plot.pointsOnly === true,
      pointMarkersRadius: plot.pointsOnly ? 1.6 : undefined,
    }, paneIndex);
    series.setData(plot.data);
    studySeriesRef.current.push(series);
    return series;
  }, []);

  const addIndicatorPane = useCallback((chart: IChartApi, key: 'rsi' | 'macd' | 'stoch'): number => {
    const pane = chart.addPane();
    const idx = pane.paneIndex();
    paneMapRef.current[key] = idx;
    pane.setHeight(PANE_HEIGHTS[key]);
    return idx;
  }, []);

  const applySeries = useCallback((klines: Kline[], s: IndicatorSettings, fit = false) => {
    const chart = chartRef.current;
    if (!chart || klines.length === 0) return;

    const theme = chartThemeRef.current;
    const series = computeAllChartSeries(klines, s);

    // --- Pane 0: Main chart (candles / heikin ashi / line / area) ---
    signalMarkersRef.current?.detach();
    signalMarkersRef.current = null;
    compositeMarkersRef.current?.detach();
    compositeMarkersRef.current = null;
    removeSeriesSafe(chart, candleSeriesRef);
    if (s.candleMode === 'line') {
      const line = chart.addSeries(LineSeries, {
        color: theme.lineColor,
        lineWidth: 2,
        priceLineVisible: true,
        lastValueVisible: true,
      }, 0);
      line.setData(klinesToCloseLine(klines));
      candleSeriesRef.current = line;
    } else if (s.candleMode === 'area') {
      const area = chart.addSeries(AreaSeries, {
        lineColor: theme.lineColor,
        lineWidth: 2,
        topColor: theme.areaTop,
        bottomColor: theme.areaBottom,
      }, 0);
      area.setData(klinesToCloseLine(klines));
      candleSeriesRef.current = area;
    } else {
      const candle = chart.addSeries(CandlestickSeries, {
        upColor: theme.upColor,
        downColor: theme.downColor,
        borderVisible: false,
        wickUpColor: theme.upColor,
        wickDownColor: theme.downColor,
      }, 0);
      candle.setData(series.candles);
      candleSeriesRef.current = candle;
    }

    // Confluence signal markers — yalnız bağlanmış şamlar üzərində hesablanır
    const confluenceMarkers = computeConfluenceMarkers(klines, s);
    if (confluenceMarkers.length && candleSeriesRef.current) {
      signalMarkersRef.current = createSeriesMarkers(candleSeriesRef.current, confluenceMarkers);
    }

    // Siqnal Cəmi — ayrıca marker qatı; confluence markerlərinə toxunmur
    const comp = compositeAllowedRef.current ? computeComposite(klines, s) : null;
    setComposite(comp);
    const compMarkers = compositeMarkers(comp, s.composite);
    if (compMarkers.length && candleSeriesRef.current) {
      compositeMarkersRef.current = createSeriesMarkers(candleSeriesRef.current, compMarkers);
    }

    if (!hoveringRef.current) {
      const src = displayKlinesForCandles(klines, s.candleMode);
      setLegend(legendFromKline(src[src.length - 1]));
    }

    removeSeriesSafe(chart, volumeSeriesRef);
    if (s.volume.enabled && series.volume.length) {
      volumeSeriesRef.current = chart.addSeries(HistogramSeries, {
        priceScaleId: 'volume',
        priceFormat: { type: 'volume' },
      }, 0);
      volumeSeriesRef.current.setData(series.volume);
      chart.priceScale('volume', 0).applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    }

    // TradingView-style Supertrend: xətt YOX, yalnız qiymətlə ST səviyyəsi
    // arasındakı yaşıl (bullish) / qırmızı (bearish) area fill — overlay çəkir.
    if (s.superTrend.enabled && series.superTrend.length) {
      const lastSt = series.superTrend[series.superTrend.length - 1];
      setStInfo({ value: lastSt.value, trend: lastSt.trend });
      stDataRef.current = series.superTrend.map(p => ({ time: p.time as number, value: p.value, trend: p.trend }));
    } else {
      setStInfo(null);
      stDataRef.current = [];
    }

    // Zone + formasiya analizi — yalnız bağlanmış şamlar üzərində (no look-ahead)
    const needsAnalysis = s.analysis.supplyZones || s.analysis.demandZones || s.analysis.patterns;
    const closedKlines = needsAnalysis ? klines.filter(k => k.closeTime <= Date.now()) : [];

    if (s.analysis.supplyZones || s.analysis.demandZones) {
      const allZones = detectChartZones(closedKlines);
      setZones(allZones.filter(z =>
        z.type === 'supply' ? s.analysis.supplyZones : s.analysis.demandZones,
      ));
    } else {
      setZones([]);
    }

    setPatterns(s.analysis.patterns ? detectChartPatterns(closedKlines) : []);

    chart.panes()[0]?.setHeight(PANE_HEIGHTS.main);

    // Rebuild indicator panes from scratch
    removeSeriesSafe(chart, rsiSeriesRef);
    [macdHistRef, macdLineRef, macdSignalRef].forEach(ref => removeSeriesSafe(chart, ref));
    [stochKRef, stochDRef].forEach(ref => removeSeriesSafe(chart, ref));
    clearStudySeries(chart);
    clearIndicatorPanes(chart);

    // ── Registr indikatorları: overlay-lər əsas panelə ──
    const volumeOk = hasRealVolume(klines);
    setHasVolume(volumeOk);
    const activeStudies = STUDIES.filter(def => {
      const state = s.studies?.[def.key];
      if (!state?.enabled) return false;
      return !(def.needsVolume && !volumeOk);
    });

    for (const def of activeStudies.filter(d => d.placement === 'overlay')) {
      for (const plot of computeStudy(def, klines, s.studies[def.key].params, theme)) {
        drawStudyPlot(chart, plot, 0);
      }
    }

    if (s.rsi.enabled && s.rsi.panel && series.rsi.length) {
      const idx = addIndicatorPane(chart, 'rsi');
      rsiSeriesRef.current = chart.addSeries(LineSeries, {
        color: theme.rsi, lineWidth: 2, title: 'RSI',
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
      }, idx);
      rsiSeriesRef.current.setData(series.rsi);
      rsiSeriesRef.current.createPriceLine({
        price: s.rsi.overbought, color: 'rgba(239,83,80,0.7)', lineWidth: 1,
        lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `OB ${s.rsi.overbought}`,
      });
      rsiSeriesRef.current.createPriceLine({
        price: s.rsi.oversold, color: 'rgba(38,166,154,0.7)', lineWidth: 1,
        lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `OS ${s.rsi.oversold}`,
      });
      rsiSeriesRef.current.createPriceLine({
        price: 50, color: 'rgba(150,150,150,0.35)', lineWidth: 1,
        lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: '',
      });
    }

    if (s.macd.enabled && s.macd.panel && series.macd.histogram.length) {
      const idx = addIndicatorPane(chart, 'macd');
      macdHistRef.current = chart.addSeries(HistogramSeries, { title: 'MACD Hist' }, idx);
      macdHistRef.current.setData(series.macd.histogram);
      macdLineRef.current = chart.addSeries(LineSeries, { color: theme.macd, lineWidth: 1, title: 'MACD' }, idx);
      macdLineRef.current.setData(series.macd.macd);
      macdSignalRef.current = chart.addSeries(LineSeries, { color: theme.macdSignal, lineWidth: 1, title: 'Signal' }, idx);
      macdSignalRef.current.setData(series.macd.signal);
    }

    if (s.stochRsi.enabled && s.stochRsi.panel && series.stochRsi.k.length) {
      const idx = addIndicatorPane(chart, 'stoch');
      stochKRef.current = chart.addSeries(LineSeries, {
        color: theme.stochK, lineWidth: 2, title: 'Stoch K',
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
      }, idx);
      stochKRef.current.setData(series.stochRsi.k);
      stochKRef.current.createPriceLine({
        price: s.stochRsi.overbought, color: 'rgba(239,83,80,0.7)', lineWidth: 1,
        lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `OB ${s.stochRsi.overbought}`,
      });
      stochKRef.current.createPriceLine({
        price: s.stochRsi.oversold, color: 'rgba(38,166,154,0.7)', lineWidth: 1,
        lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `OS ${s.stochRsi.oversold}`,
      });
      stochDRef.current = chart.addSeries(LineSeries, { color: theme.stochD, lineWidth: 1, title: 'Stoch D' }, idx);
      stochDRef.current.setData(series.stochRsi.d);
    }

    // ── Registr indikatorları: osilatorlar öz panelində ──
    for (const def of activeStudies.filter(d => d.placement === 'pane')) {
      const plots = computeStudy(def, klines, s.studies[def.key].params, theme);
      if (plots.length === 0) continue;

      const pane = chart.addPane();
      const idx = pane.paneIndex();
      pane.setHeight(def.paneHeight ?? 100);

      let first: ReturnType<typeof drawStudyPlot> | null = null;
      for (const plot of plots) {
        const created = drawStudyPlot(chart, plot, idx, def.fixedRange);
        first ??= created;
      }

      for (const level of def.levels ?? []) {
        first?.createPriceLine({
          price: level.value,
          color: level.color,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: level.title ?? '',
        });
      }
    }

    // ── Siqnal Cəmi skor paneli (−100 … +100) ──
    if (comp && s.composite.pane) {
      const data = compositeHistogram(klines, comp);
      if (data.length) {
        const pane = chart.addPane();
        const idx = pane.paneIndex();
        pane.setHeight(90);
        const hist = chart.addSeries(HistogramSeries, {
          title: 'Cəm skor',
          priceLineVisible: false,
          lastValueVisible: true,
          autoscaleInfoProvider: () => ({ priceRange: { minValue: -100, maxValue: 100 } }),
        }, idx);
        hist.setData(data);
        studySeriesRef.current.push(hist);
        const lv = Math.min(100, Math.max(1, s.composite.buyLevel));
        const sv = Math.min(100, Math.max(lv, s.composite.strongLevel));
        for (const [price, color] of [
          [sv, 'rgba(0,200,83,0.6)'], [lv, 'rgba(38,166,154,0.5)'],
          [-lv, 'rgba(239,83,80,0.5)'], [-sv, 'rgba(213,0,0,0.6)'],
        ] as const) {
          hist.createPriceLine({
            price, color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '',
          });
        }
      }
    }

    // Yalnız yeni yükləmədə: əks halda hər bağlanan şamda (1m-də hər dəqiqə)
    // istifadəçinin zoom/scroll-u sıfırlanırdı.
    if (fit) chart.timeScale().fitContent();
  }, [removeSeriesSafe, clearIndicatorPanes, clearStudySeries, drawStudyPlot, addIndicatorPane, legendFromKline]);

  const onKlinesLoadedRef = useRef(onKlinesLoaded);
  onKlinesLoadedRef.current = onKlinesLoaded;
  const onLiveKlineRef = useRef(onLiveKline);
  onLiveKlineRef.current = onLiveKline;
  const intervalRef = useRef<string>('1h');
  /**
   * Hər yükləməyə nömrə: TF/simvol tez dəyişəndə köhnə (gec gələn) cavab yeni
   * TF-in üzərinə çəkilməsin. `loadedKeyRef` — klinesRef hansı simvol+TF-ə
   * aiddir; yükləmə bitənə qədər realtime şamlar qəbul edilmir, əks halda yeni
   * TF-in şamları köhnə TF massivinə əlavə olunub cədvəl keşinə ötürülürdü.
   */
  const loadSeqRef = useRef(0);
  const loadedKeyRef = useRef<string | null>(null);

  const loadData = useCallback(async (sym: string, assetType: ChartAsset['type'], tf: ChartTimeframe, s: IndicatorSettings) => {
    const seq = ++loadSeqRef.current;
    const interval = getBinanceInterval(tf);
    intervalRef.current = interval;
    loadedKeyRef.current = null;
    klinesRef.current = [];
    setLoading(true);
    setError(null);
    try {
      const klines = await getChartKlines(assetType, sym, interval, CHART_KLINE_LIMIT);
      if (seq !== loadSeqRef.current) return; // daha yeni yükləmə başlayıb
      // Own copy — the fetched array is handed to onKlinesLoaded (and cached
      // upstream); realtime updates must not mutate it behind the cache's back.
      klinesRef.current = [...klines];
      loadedKeyRef.current = `${sym}|${interval}`;
      applySeries(klines, s, true);
      onKlinesLoadedRef.current?.(interval, klines);
      setLoading(false);
    } catch (err: unknown) {
      if (seq !== loadSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load chart data');
      setLoading(false);
    }
  }, [applySeries, getBinanceInterval]);

  const handleRealtimeKline = useCallback((kline: Kline, isClosed: boolean) => {
    const candle = candleSeriesRef.current;
    if (!candle) return;
    // Cari TF-in tarixçəsi hələ yüklənməyib — bu şamı köhnə massivə qatma
    if (!loadedKeyRef.current || !loadedKeyRef.current.endsWith(`|${intervalRef.current}`)) return;

    const klines = klinesRef.current;
    const last = klines[klines.length - 1];
    if (last && last.openTime === kline.openTime) {
      klines[klines.length - 1] = kline;
    } else if (isClosed) {
      klines.push(kline);
      if (klines.length > CHART_KLINE_LIMIT) klines.shift();
    } else if (!last || last.openTime !== kline.openTime) {
      klines.push(kline);
      // This (new in-progress candle) is the branch that actually runs once
      // per bar — without trimming here the array grows without bound.
      if (klines.length > CHART_KLINE_LIMIT) klines.shift();
    }

    const s = settingsRef.current;
    const display = displayKlinesForCandles(klines, s.candleMode);
    const bar = display[display.length - 1];
    if (!bar) return;

    const time = toChartTime(bar.openTime);
    if (s.candleMode === 'line' || s.candleMode === 'area') {
      (candle as ISeriesApi<'Line'>).update({ time, value: bar.close });
    } else {
      (candle as ISeriesApi<'Candlestick'>).update({ time, open: bar.open, high: bar.high, low: bar.low, close: bar.close });
    }
    if (!hoveringRef.current) setLegend(legendFromKline(bar));

    if (volumeSeriesRef.current) {
      const theme = chartThemeRef.current;
      volumeSeriesRef.current.update({
        time,
        value: bar.volume,
        color: bar.close >= bar.open ? theme.volumeUp : theme.volumeDown,
      });
    }

    if (isClosed) {
      applySeries(klines, s);
      setClosedBarSeq(n => n + 1);
      // Bağlanan şamı yuxarıya ötür — cədvəl və qərar mühərriki köhnə
      // məlumatla qalmasın (əvvəl yalnız ilk yükləmədə ötürülürdü).
      onKlinesLoadedRef.current?.(intervalRef.current, [...klines]);
    }
    onLiveKlineRef.current?.(intervalRef.current, kline, isClosed);
  }, [applySeries]);

  useEffect(() => {
    if (!containerRef.current) return;

    const initialTheme = getChartTheme(document.documentElement.classList.contains('dark'));
    const chart = createChart(containerRef.current, {
      ...buildChartOptions(initialTheme),
      width: containerRef.current.clientWidth,
      height: 680,
      autoSize: true,
    });
    chartRef.current = chart;
    chart.panes()[0]?.setHeight(PANE_HEIGHTS.main);

    const ro = new ResizeObserver(() => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({ width: containerRef.current.clientWidth });
      }
    });
    ro.observe(containerRef.current);

    // TradingView-style legend: follow the crosshair, fall back to last bar.
    const onCrosshair = (param: MouseEventParams) => {
      const main = candleSeriesRef.current;
      if (!main) return;
      if (!param.time || !param.point) {
        hoveringRef.current = false;
        const s = settingsRef.current;
        const src = displayKlinesForCandles(klinesRef.current, s.candleMode);
        setLegend(legendFromKline(src[src.length - 1]));
        return;
      }
      hoveringRef.current = true;
      const sd = param.seriesData.get(main) as
        | { open?: number; high?: number; low?: number; close?: number; value?: number }
        | undefined;
      if (!sd) return;
      if (sd.open != null && sd.close != null) {
        setLegend({
          open: sd.open,
          high: sd.high ?? sd.close,
          low: sd.low ?? sd.close,
          close: sd.close,
          volume: null,
          changePct: sd.open > 0 ? ((sd.close - sd.open) / sd.open) * 100 : 0,
        });
      } else if (sd.value != null) {
        setLegend({ open: sd.value, high: sd.value, low: sd.value, close: sd.value, volume: null, changePct: 0 });
      }
    };
    chart.subscribeCrosshairMove(onCrosshair);

    return () => {
      chart.unsubscribeCrosshairMove(onCrosshair);
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      signalMarkersRef.current = null;
      compositeMarkersRef.current = null;
      studySeriesRef.current = [];
      paneMapRef.current = { rsi: -1, macd: -1, stoch: -1 };
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Log price scale (TradingView "log" toggle)
  useEffect(() => {
    chartRef.current?.priceScale('right').applyOptions({
      mode: logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    });
  }, [logScale]);

  /** Download the current chart as PNG. */
  const takeScreenshot = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    try {
      const canvas = chart.takeScreenshot();
      const link = document.createElement('a');
      link.download = `${symbol}-${timeframe}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch { /* screenshot unsupported */ }
  }, [symbol, timeframe]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    chart.applyOptions(buildChartOptions(chartTheme));
    if (klinesRef.current.length > 0) {
      applySeries(klinesRef.current, settingsRef.current);
    }
  }, [isDark, chartTheme, applySeries]);

  useEffect(() => {
    if (!symbol) return;
    loadData(symbol, type, timeframe, settingsRef.current);
    // `settings` is deliberately NOT a dependency: toggling an indicator is a
    // pure client-side redraw — refetching 3000 candles per toggle blanked
    // the chart and hammered the API.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, type, timeframe, loadData]);

  useEffect(() => {
    if (klinesRef.current.length > 0) {
      applySeries(klinesRef.current, settings);
    }
  }, [settings, applySeries, compositeAllowed]);

  useEffect(() => {
    if (!symbol || type !== 'crypto') {
      wsRef.current?.destroy();
      wsRef.current = null;
      return;
    }
    wsRef.current?.destroy();
    const ws = new ChartKlineWebSocket(symbol, getBinanceInterval(timeframe), handleRealtimeKline);
    ws.connect();
    wsRef.current = ws;
    return () => { ws.destroy(); wsRef.current = null; };
  }, [symbol, type, timeframe, getBinanceInterval, handleRealtimeKline]);

  const toggleIndicator = useCallback((key: keyof IndicatorSettings) => {
    setSettings(prev => {
      const next = { ...prev };
      if (key === 'volume') next.volume = { ...prev.volume, enabled: !prev.volume.enabled };
      else if (key === 'superTrend') next.superTrend = { ...prev.superTrend, enabled: !prev.superTrend.enabled };
      else if (key === 'rsi') next.rsi = { ...prev.rsi, enabled: !prev.rsi.enabled };
      else if (key === 'macd') next.macd = { ...prev.macd, enabled: !prev.macd.enabled };
      else if (key === 'stochRsi') next.stochRsi = { ...prev.stochRsi, enabled: !prev.stochRsi.enabled };
      return next;
    });
  }, []);

  const togglePanel = useCallback((key: 'rsi' | 'macd' | 'stochRsi') => {
    setSettings(prev => ({
      ...prev,
      [key]: { ...prev[key], panel: !prev[key].panel },
    }));
  }, []);

  const updateSettings = useCallback((partial: Partial<IndicatorSettings>) => {
    setSettings(prev => ({ ...prev, ...partial }));
  }, []);

  /** Registr indikatorunu aç/bağla */
  const toggleStudy = useCallback((key: string) => {
    setSettings(prev => {
      const state = prev.studies[key];
      if (!state) return prev;
      return {
        ...prev,
        studies: { ...prev.studies, [key]: { ...state, enabled: !state.enabled } },
      };
    });
  }, []);

  /** Registr indikatorunun bir parametrini dəyiş */
  const updateStudyParam = useCallback((key: string, param: string, value: number) => {
    setSettings(prev => {
      const state = prev.studies[key];
      if (!state) return prev;
      return {
        ...prev,
        studies: {
          ...prev.studies,
          [key]: { ...state, params: { ...state.params, [param]: value } },
        },
      };
    });
  }, []);

  /**
   * Bütün indikatorları eyni anda aç / bağla — Indicators menyusundakı
   * "hamısı" düymələri. Əhatə: volume + SuperTrend + RSI + MACD + Stoch,
   * bütün kitabxana indikatorları və S/D zona + formasiya analizi.
   *
   * Siqnal mühərrikinə (Signals menyusu) TOXUNMUR — o ayrı bölmədir və
   * kütləvi açılış istənilməz marker seli yarada bilər.
   */
  const setAllIndicators = useCallback((on: boolean) => {
    setSettings(prev => ({
      ...prev,
      volume: { ...prev.volume, enabled: on },
      rsi: { ...prev.rsi, enabled: on },
      macd: { ...prev.macd, enabled: on },
      stochRsi: { ...prev.stochRsi, enabled: on },
      superTrend: { ...prev.superTrend, enabled: on },
      trend4x4: { ...prev.trend4x4, enabled: on },
      analysis: { supplyZones: on, demandZones: on, patterns: on },
      studies: Object.fromEntries(
        Object.entries(prev.studies).map(([k, v]) => [k, { ...v, enabled: on }]),
      ),
    }));
  }, []);

  // Seçim brauzerdə qalır — hər qrafik açılışında sıfırdan seçmək lazım olmasın
  useEffect(() => {
    saveChartSettings(settings);
  }, [settings]);

  return {
    containerRef,
    timeframe,
    setTimeframe,
    settings,
    toggleIndicator,
    togglePanel,
    updateSettings,
    toggleStudy,
    updateStudyParam,
    setAllIndicators,
    loading,
    error,
    legend,
    stInfo,
    zones,
    patterns,
    hasVolume,
    closedBarSeq,
    logScale,
    setLogScale,
    takeScreenshot,
    /** Drawing layer üçün chart/series çıxışı */
    chartRef,
    mainSeriesRef: candleSeriesRef,
    klinesRef,
    stDataRef,
    /** Siqnal Cəmi nəticəsi (icazə yoxdursa və ya sönülüdürsə null) */
    composite,
  };
}
