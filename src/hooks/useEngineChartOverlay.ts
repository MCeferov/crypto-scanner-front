import { useEffect, useRef, type RefObject } from 'react';
import {
  LineSeries,
  LineStyle,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import { useEngineOverlay } from '../indicators/engine/overlay';

const GREEN = '#22c55e';
const RED = '#ef4444';
const AMBER = '#f59e0b';

function toTime(ms: number): Time {
  return Math.floor(ms / 1000) as Time;
}

/**
 * Mühərrikin siqnallarını (E/C LONG/SHORT) və açıq əməliyyatın Entry/SL/TP
 * xətlərini qrafikə çəkir. Marker-lər görünməz köməkçi seriyaya bağlanır —
 * əsas şam seriyası indikator dəyişəndə yenidən yaradılır və marker-ləri itirir.
 */
export function useEngineChartOverlay(
  chartRef: RefObject<IChartApi | null>,
  interval: string,
  /** Qrafik yenidən quruldu/şam bağlandı — yenidən çək */
  redrawSeq: number,
  /** İstifadəçi seçimi: EL/CL markerləri və Entry/SL/TP xətləri ayrı-ayrı */
  show: { markers: boolean; lines: boolean } = { markers: true, lines: true },
) {
  const overlay = useEngineOverlay();
  const hostRef = useRef<ISeriesApi<'Line'> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const linesRef = useRef<IPriceLine[]>([]);

  const clear = () => {
    const chart = chartRef.current;
    try { markersRef.current?.detach(); } catch { /* chart silinib */ }
    markersRef.current = null;
    if (hostRef.current) {
      for (const l of linesRef.current) {
        try { hostRef.current.removePriceLine(l); } catch { /* */ }
      }
      if (chart) {
        try { chart.removeSeries(hostRef.current); } catch { /* */ }
      }
    }
    linesRef.current = [];
    hostRef.current = null;
  };

  useEffect(() => {
    const chart = chartRef.current;
    clear();
    if (!chart || !overlay || overlay.tf !== interval) return;
    const wantMarkers = show.markers && overlay.markers.length > 0;
    const wantLines = show.lines && !!overlay.trade;
    if (!wantMarkers && !wantLines) return;

    const host = chart.addSeries(LineSeries, {
      lineVisible: false,
      pointMarkersVisible: false,
      crosshairMarkerVisible: false,
      priceLineVisible: false,
      lastValueVisible: false,
      title: '',
    }, 0);
    hostRef.current = host;

    // Vaxt üzrə unikal və artan sıra (lightweight-charts tələbi)
    const sorted = [...overlay.markers].sort((a, b) => a.time - b.time);
    const points = new Map<number, number>();
    for (const m of sorted) points.set(Math.floor(m.time / 1000), m.price);
    host.setData([...points.entries()].map(([t, v]) => ({ time: t as Time, value: v })));

    const markers: SeriesMarker<Time>[] = sorted.map(m => {
      const long = m.kind.endsWith('LONG');
      const early = m.kind.startsWith('EARLY');
      return {
        time: toTime(m.time),
        position: long ? 'atPriceBottom' : 'atPriceTop',
        price: m.price,
        shape: long ? 'arrowUp' : 'arrowDown',
        color: early ? AMBER : long ? GREEN : RED,
        text: `${early ? 'E' : 'C'}${long ? 'L' : 'S'} ${Math.round(m.score)}`,
      };
    });
    if (wantMarkers && markers.length) markersRef.current = createSeriesMarkers(host, markers);

    if (wantLines && overlay.trade) {
      const { entry, stop, tp, side } = overlay.trade;
      const add = (price: number, color: string, title: string, style = LineStyle.Dashed) => {
        if (!Number.isFinite(price)) return;
        linesRef.current.push(host.createPriceLine({
          price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title,
        }));
      };
      add(entry, '#94a3b8', `Entry ${side}`, LineStyle.Solid);
      add(stop, RED, 'SL');
      tp.forEach((p, i) => add(p, GREEN, `TP${i + 1}`));
    }
    return clear;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartRef, overlay, interval, redrawSeq, show.markers, show.lines]);
}
