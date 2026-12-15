import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
  COMPOSITE_CLASSES,
  COMPOSITE_COLOR,
  COMPOSITE_LABEL,
  type CompositeResult,
  type TradeStats,
} from '../../indicators/compositeSignal';
import { SIGNAL_INDICATOR_BY_KEY } from '../../types/chart';

/**
 * "Siqnal Cəmi"nin cari vəziyyəti və qrafikdəki tarixçə üzrə keçmiş testi.
 * Bütün rəqəmlər qrafikdə yüklənmiş şamlardan, yalnız bağlanmış şamlarla.
 */

function pct(v: number | null, digits = 2, sign = true): string {
  if (v === null || !Number.isFinite(v)) return '—';
  return `${sign && v > 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function tone(v: number | null): string {
  if (v === null || v === 0) return 'var(--chart-text)';
  return v > 0 ? '#26a69a' : '#ef5350';
}

function fmtDate(t: number | null): string {
  if (t === null) return '—';
  const d = new Date(t * 1000);
  return d.toLocaleDateString('az-AZ', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

function TradeLine({ title, t }: { title: string; t: TradeStats }) {
  const pf = t.profitFactor === null ? '—' : Number.isFinite(t.profitFactor) ? t.profitFactor.toFixed(2) : '∞';
  return (
    <tr style={{ borderTop: '1px solid var(--chart-border)' }}>
      <td className="py-1 pr-2 whitespace-nowrap">{title}</td>
      <td className="py-1 px-2 text-right">{t.trades}</td>
      <td className="py-1 px-2 text-right">{pct(t.winRate, 0, false)}</td>
      <td className="py-1 px-2 text-right" style={{ color: tone(t.avgPct) }}>{pct(t.avgPct)}</td>
      <td className="py-1 px-2 text-right" style={{ color: tone(t.totalPct) }}>{t.trades ? pct(t.totalPct, 1) : '—'}</td>
      <td className="py-1 px-2 text-right" style={{ color: t.profitFactor !== null && t.profitFactor >= 1 ? '#26a69a' : t.profitFactor !== null ? '#ef5350' : undefined }}>{pf}</td>
      <td className="py-1 pl-2 text-right whitespace-nowrap">
        {t.open ? (
          <span style={{ color: tone(t.open.pnlPct) }}>
            {t.open.dir === 1 ? 'LONG' : 'SHORT'} {pct(t.open.pnlPct)}
          </span>
        ) : '—'}
      </td>
    </tr>
  );
}

/** İcazəli istifadəçidə indikator sönülüdürsə — bir kliklə yandırmaq üçün zolaq */
export function CompositeOffBar({ onEnable }: { onEnable: () => void }) {
  return (
    <div
      className="border-t flex items-center gap-2 px-3 py-2 text-xs flex-wrap"
      style={{ borderColor: 'var(--chart-border)', background: 'var(--accent-soft)', color: 'var(--chart-text)' }}
    >
      <b style={{ color: 'var(--accent)' }}>Σ Siqnal Cəmi</b>
      <span>— bütün indikatorların cəmi: BUY / SELL / STRONG BUY / STRONG SELL və keçmiş test.</span>
      <span className="flex-1" />
      <button
        type="button"
        onClick={onEnable}
        className="px-3 py-1 rounded-md font-semibold"
        style={{ background: 'var(--accent)', color: '#fff' }}
      >
        Yandır
      </button>
    </div>
  );
}

export function CompositeStatsBar({ result, onDisable }: { result: CompositeResult; onDisable?: () => void }) {
  const [open, setOpen] = useState(true);
  const { current, stats } = result;
  const cls = current?.cls ?? 0;

  return (
    <div className="border-t text-[11px]" style={{ borderColor: 'var(--chart-border)', color: 'var(--chart-text)' }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center gap-2 px-3 py-1.5 text-left flex-wrap"
      >
        <b style={{ color: 'var(--chart-text-bright)' }}>Σ Siqnal Cəmi</b>
        {result.members.length === 0 ? (
          <span style={{ color: '#f3a52f' }}>İndikator seçilməyib — "Cəm" menyusundan seçin</span>
        ) : current ? (
          <>
            <span className="px-1.5 py-0.5 rounded font-semibold" style={{ background: `${COMPOSITE_COLOR[cls]}22`, color: COMPOSITE_COLOR[cls] }}>
              {COMPOSITE_LABEL[cls]}
            </span>
            <span>skor <b style={{ color: tone(current.score) }}>{current.score > 0 ? '+' : ''}{current.score}</b></span>
            <span className="hidden md:inline" style={{ color: 'var(--chart-text-dim)' }}>
              {Object.entries(current.votes).map(([k, v]) => (
                <span key={k} className="mr-2">
                  {SIGNAL_INDICATOR_BY_KEY[k]?.label ?? k}{' '}
                  <b style={{ color: v === 1 ? '#26a69a' : v === -1 ? '#ef5350' : 'var(--chart-text-dim)' }}>
                    {v === 1 ? 'AL' : v === -1 ? 'SAT' : '—'}
                  </b>
                </span>
              ))}
            </span>
          </>
        ) : (
          <span style={{ color: 'var(--chart-text-dim)' }}>hələ kifayət qədər şam yoxdur</span>
        )}
        <span className="flex-1" />
        <span style={{ color: 'var(--chart-text-dim)' }}>Keçmiş test</span>
        {open ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
      </button>
      {onDisable && open && (
        <div className="px-3 pb-1 -mt-1 text-right">
          <button type="button" onClick={onDisable} className="text-[10px] underline" style={{ color: 'var(--chart-text-dim)' }}>
            Siqnal Cəmini söndür
          </button>
        </div>
      )}

      {open && result.members.length > 0 && (
        <div className="px-3 pb-2 space-y-2">
          <div style={{ color: 'var(--chart-text-dim)' }}>
            Qrafikdəki tarixçə: {fmtDate(stats.from)} – {fmtDate(stats.to)} · {stats.bars} şam.
            "Düz çıxıb" = siqnaldan {stats.horizon} şam sonra qiymət siqnal istiqamətində olub.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full font-mono">
              <thead>
                <tr style={{ color: 'var(--chart-text-dim)' }}>
                  <th className="text-left font-normal pr-2">Siqnal</th>
                  <th className="text-right font-normal px-2">Sayı</th>
                  <th className="text-right font-normal px-2">Ölçülən</th>
                  <th className="text-right font-normal px-2">Düz çıxıb</th>
                  <th className="text-right font-normal pl-2">Orta hərəkət (+{stats.horizon} şam)</th>
                </tr>
              </thead>
              <tbody>
                {COMPOSITE_CLASSES.map(c => {
                  const s = stats.byClass[c];
                  return (
                    <tr key={c} style={{ borderTop: '1px solid var(--chart-border)' }}>
                      <td className="py-1 pr-2 font-semibold whitespace-nowrap" style={{ color: COMPOSITE_COLOR[c] }}>{COMPOSITE_LABEL[c]}</td>
                      <td className="py-1 px-2 text-right">{s.count}</td>
                      <td className="py-1 px-2 text-right">{s.measured}</td>
                      <td className="py-1 px-2 text-right">{pct(s.hitRate, 0, false)}</td>
                      <td className="py-1 pl-2 text-right" style={{ color: tone(s.avgMovePct) }}>{pct(s.avgMovePct)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full font-mono">
              <thead>
                <tr style={{ color: 'var(--chart-text-dim)' }}>
                  <th className="text-left font-normal pr-2">Siqnaldan siqnala</th>
                  <th className="text-right font-normal px-2">Əməliyyat</th>
                  <th className="text-right font-normal px-2">Qazanc %</th>
                  <th className="text-right font-normal px-2">Orta</th>
                  <th className="text-right font-normal px-2">Cəmi</th>
                  <th className="text-right font-normal px-2">PF</th>
                  <th className="text-right font-normal pl-2">İndi açıq</th>
                </tr>
              </thead>
              <tbody>
                <TradeLine title="Bütün siqnallar" t={stats.flip} />
                <TradeLine title="Yalnız STRONG giriş" t={stats.strongOnly} />
              </tbody>
            </table>
          </div>
          <div style={{ color: 'var(--chart-text-dim)' }}>
            Giriş və çıxış siqnal şamının bağlanış qiymətilə, əks siqnalda çıxılır; komissiya və stop nəzərə alınmayıb.
            PF (Profit Factor) 1-dən böyükdürsə tarixdə mənfəətli olub. Keçmiş nəticə gələcəyə zəmanət deyil.
          </div>
        </div>
      )}
    </div>
  );
}
