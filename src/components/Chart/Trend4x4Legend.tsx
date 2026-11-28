import { RotateCw } from 'lucide-react';
import type { AssetType } from '../../types/asset';
import type { Trend4x4Data, TrendState } from '../../services/trend4x4Api';
import { TREND4X4_COLORS, type Trend4x4Status } from '../../hooks/useTrend4x4';
import { formatAssetPrice } from '../../utils/formatters';

interface Trend4x4LegendProps {
  status: Trend4x4Status;
  data: Trend4x4Data | null;
  error: string | null;
  onRetry: () => void;
  showMtf: boolean;
  type: AssetType;
}

const surface = {
  background: 'color-mix(in srgb, var(--chart-bg) 78%, transparent)',
  color: 'var(--chart-text)',
  backdropFilter: 'blur(4px)',
} as const;

function stateLabel(state: TrendState | null): { text: string; color: string } {
  if (state === 1) return { text: '▲ Bull', color: TREND4X4_COLORS.fastBull };
  if (state === -1) return { text: '▼ Bear', color: TREND4X4_COLORS.fastBear };
  if (state === 0) return { text: '◆ Mixed', color: 'var(--chart-text-dim)' };
  return { text: '—', color: 'var(--chart-text-dim)' };
}

function Swatch({ color, width }: { color: string; width: number }) {
  return <span className="inline-block w-3 rounded-full" style={{ height: width, background: color }} />;
}

/**
 * 4x4 Trend legend-i — OHLC legend-inin altında. Bütün dəyərlər backend
 * cavabından oxunur; burada heç nə hesablanmır.
 */
export function Trend4x4Legend({ status, data, error, onRetry, showMtf, type }: Trend4x4LegendProps) {
  if (status === 'idle') return null;

  const current = data?.current ?? null;
  const overall = stateLabel(current?.state ?? null);
  const last = current?.lastSignal ?? null;

  return (
    <div className="flex flex-col gap-1 w-fit max-w-full">
      <div className="flex items-center gap-2 px-2.5 py-1 rounded-md text-[11px] font-mono flex-wrap" style={surface}>
        <span className="font-sans font-semibold" style={{ color: 'var(--chart-text-bright)' }}>4x4 Trend</span>

        {status === 'loading' && (
          <span className="flex items-center gap-1.5 font-sans" style={{ color: 'var(--chart-text-dim)' }}>
            <span
              className="w-3 h-3 rounded-full border-2 border-t-transparent animate-spin"
              style={{ borderColor: 'var(--accent-ring)', borderTopColor: 'var(--accent)' }}
            />
            yüklənir…
          </span>
        )}

        {status === 'empty' && (
          <span className="font-sans" style={{ color: 'var(--chart-text-dim)' }}>
            Bu timeframe üçün kifayət qədər tarixçə yoxdur
          </span>
        )}

        {status === 'error' && (
          <span className="flex items-center gap-1.5 font-sans pointer-events-auto" style={{ color: '#ef5350' }}>
            {error ?? 'Məlumat alınmadı'}
            <button
              type="button"
              onClick={onRetry}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded border hover:opacity-80"
              style={{ borderColor: 'rgba(239,83,80,.35)' }}
              title="Yenidən cəhd et"
            >
              <RotateCw size={10} /> Retry
            </button>
          </span>
        )}

        {current && (status === 'ready' || status === 'error') && (
          <>
            <b style={{ color: overall.color }}>{overall.text}</b>
            <span className="flex items-center gap-1" title={`Fast ${data!.params.fast.period}/${data!.params.fast.multiplier}`}>
              <Swatch color={current.fast === 1 ? TREND4X4_COLORS.fastBull : TREND4X4_COLORS.fastBear} width={2} />
              Fast
            </span>
            <span className="flex items-center gap-1" title={`Slow ${data!.params.slow.period}/${data!.params.slow.multiplier}`}>
              <Swatch color={current.slow === 1 ? TREND4X4_COLORS.slowBull : TREND4X4_COLORS.slowBear} width={4} />
              Slow
            </span>
            {last && (
              <span>
                Son:{' '}
                <b style={{ color: last.type === 'BUY' ? TREND4X4_COLORS.buy : TREND4X4_COLORS.sell }}>
                  {last.type}
                </b>{' '}
                @ {formatAssetPrice(last.price, type)}
              </span>
            )}
          </>
        )}
      </div>

      {showMtf && data && data.mtf.length > 0 && (
        <div className="flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] font-mono w-fit" style={surface}>
          {data.mtf.map(entry => {
            const st = stateLabel(entry.state);
            const isCurrent = entry.interval === data.interval;
            return (
              <span
                key={entry.interval}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded"
                style={{
                  background: isCurrent ? 'var(--accent-soft)' : 'transparent',
                  color: 'var(--chart-text-bright)',
                }}
                title={entry.state == null ? 'Məlumat yoxdur' : `Fast ${entry.fast === 1 ? '▲' : '▼'} · Slow ${entry.slow === 1 ? '▲' : '▼'}`}
              >
                {entry.interval.toUpperCase()}
                <b style={{ color: st.color }}>{st.text.split(' ')[0]}</b>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
