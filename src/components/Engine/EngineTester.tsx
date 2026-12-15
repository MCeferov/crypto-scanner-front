import React, { useCallback, useState } from 'react';
import type { Kline } from '../../services/binanceApi';
import type { CoinData } from '../../context/MarketContext';
import { runEngine, type EngineResult } from '../../indicators/engine/engine';
import { closedOnly, MTF_ORDER, TF_LABEL, TF_MS, type EngineTf } from '../../indicators/engine/mtf';
import type { EngineSettings } from '../../indicators/engine/settings';
import { computeStats, type Stats, type TradeRecord } from '../../indicators/engine/stats';
import { MARKET_STATE_LABELS, STRATEGY_LABELS, TRADE_STATUS_LABELS } from '../../indicators/engine/types';
import { klinesForTf } from '../../hooks/useEngine';
import { formatPrice } from '../../utils/formatters';
import { AMBER, GREEN, RED, Row, fmtMoney, fmtPct, fmtPf } from './ui';

const MIN_TRADES_FOR_CONFIDENCE = 30;

export function StatsBlock({ st, title }: { st: Stats; title?: string }) {
  return (
    <div className="mb-2">
      {title && <p className="text-[10px] font-semibold uppercase mb-0.5" style={{ color: 'var(--chart-text-dim)' }}>{title}</p>}
      <Row label="Əməliyyat sayı" value={st.totalTrades} color={st.totalTrades < MIN_TRADES_FOR_CONFIDENCE ? AMBER : undefined} />
      <Row label="Win Rate" value={fmtPct(st.winRate)} />
      <Row label="Net Profit" value={fmtMoney(st.netProfit)} color={st.netProfit >= 0 ? GREEN : RED} />
      <Row label="Gross Profit / Loss" value={`${fmtMoney(st.grossProfit)} / ${fmtMoney(-st.grossLoss)}`} />
      <Row label="Profit Factor" value={fmtPf(st.profitFactor)} color={st.profitFactor >= 1 ? GREEN : RED} />
      <Row label="Max Drawdown" value={`${fmtMoney(st.maxDrawdown)} (${st.maxDrawdownPct.toFixed(1)}%)`} />
      <Row label="Orta qazanc / itki" value={`${fmtMoney(st.avgWin)} / ${fmtMoney(-st.avgLoss)}`} />
      <Row label="Gözlənti (R)" value={st.expectancyR.toFixed(3)} color={st.expectancyR >= 0 ? GREEN : RED} />
      <Row label="Long" value={`${st.longTrades} · ${fmtPct(st.longWinRate)} · ${fmtMoney(st.longNet)}`} />
      <Row label="Short" value={`${st.shortTrades} · ${fmtPct(st.shortWinRate)} · ${fmtMoney(st.shortNet)}`} />
      <Row label="TP1 / TP2 / TP3 nailiyyəti" value={`${fmtPct(st.tp1Rate)} / ${fmtPct(st.tp2Rate)} / ${fmtPct(st.tp3Rate)}`} />
      <Row label="Orta saxlama" value={`${st.avgHoldingBars.toFixed(1)} şam`} />
      <Row label="Ardıcıl qazanc / itki" value={`${st.maxConsecWins} / ${st.maxConsecLosses}`} />
      <Row label="Komissiya cəmi" value={fmtMoney(st.totalFees)} />
    </div>
  );
}

export interface TestRow { label: string; stats: Stats; bars: number }

export function TestTable({ rows }: { rows: TestRow[] }) {
  return (
    <table className="w-full text-[10px] font-mono mt-1">
      <thead>
        <tr style={{ color: 'var(--chart-text-dim)' }}>
          <th className="text-left font-normal">Test</th>
          <th className="text-right font-normal">n</th>
          <th className="text-right font-normal">WR</th>
          <th className="text-right font-normal">PF</th>
          <th className="text-right font-normal">Net</th>
          <th className="text-right font-normal">DD%</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(r => (
          <tr key={r.label}>
            <td className="text-left truncate max-w-[70px]" title={`${r.bars} şam`}>{r.label}</td>
            <td className="text-right" style={{ color: r.stats.totalTrades < 10 ? AMBER : undefined }}>{r.stats.totalTrades}</td>
            <td className="text-right">{fmtPct(r.stats.winRate)}</td>
            <td className="text-right" style={{ color: r.stats.profitFactor >= 1 ? GREEN : RED }}>{fmtPf(r.stats.profitFactor)}</td>
            <td className="text-right" style={{ color: r.stats.netProfit >= 0 ? GREEN : RED }}>{r.stats.netProfit.toFixed(1)}</td>
            <td className="text-right">{r.stats.maxDrawdownPct.toFixed(1)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const MAX_BARS = 1500;

function runClosed(map: Record<string, Kline[]>, tf: EngineTf, settings: EngineSettings): EngineResult | null {
  const base = klinesForTf(map, tf);
  const closed = closedOnly(base, Date.now(), TF_MS[tf]);
  if (closed.length < 150) return null;
  return runEngine({
    klines: closed.length > MAX_BARS ? closed.slice(-MAX_BARS) : closed,
    tf, htf: map, settings: { ...settings, repaintMode: 'safe' },
  });
}

export function EngineTester({
  result, settings, klineMap, coins, getAssetKlines,
}: {
  result: EngineResult;
  settings: EngineSettings;
  klineMap: Record<string, Kline[]>;
  coins: CoinData[];
  getAssetKlines: (id: string) => Record<string, Kline[]> | undefined;
}) {
  const [tfRows, setTfRows] = useState<TestRow[] | null>(null);
  const [assetRows, setAssetRows] = useState<{ rows: TestRow[]; pooled: Stats; done: number; total: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const runTfs = useCallback(() => {
    const rows: TestRow[] = [];
    for (const tf of MTF_ORDER) {
      const r = runClosed(klineMap, tf, settings);
      if (r?.stats) rows.push({ label: TF_LABEL[tf], stats: r.stats, bars: r.bars });
    }
    setTfRows(rows);
  }, [klineMap, settings]);

  const runAssets = useCallback(() => {
    const tf = result.tf;
    const targets = coins.filter(c => {
      const m = getAssetKlines(c.id);
      return m && klinesForTf(m, tf).length >= 150;
    });
    setBusy(true);
    const rows: TestRow[] = [];
    const all: TradeRecord[] = [];
    let k = 0;
    const step = () => {
      // Kiçik hissələrlə — UI donmasın
      const end = Math.min(k + 4, targets.length);
      for (; k < end; k++) {
        const c = targets[k];
        const r = runClosed(getAssetKlines(c.id)!, tf, settings);
        if (r?.stats) {
          rows.push({ label: c.baseAsset, stats: r.stats, bars: r.bars });
          all.push(...r.trades.filter(t => !t.open));
        }
      }
      setAssetRows({
        rows: [...rows].sort((a, b) => b.stats.netProfit - a.stats.netProfit),
        pooled: computeStats(all, settings.balance),
        done: k, total: targets.length,
      });
      if (k < targets.length) setTimeout(step, 0);
      else setBusy(false);
    };
    step();
  }, [coins, getAssetKlines, result.tf, settings]);

  const st = result.stats;
  const sp = result.split;
  if (!st || !sp) return null;
  const lowSample = st.totalTrades < MIN_TRADES_FOR_CONFIDENCE;
  const recent = [...result.trades].reverse().slice(0, 8);

  return (
    <div>
      <div className="rounded p-2 mb-2 text-[10px] leading-snug" style={{ border: `1px solid ${AMBER}`, color: 'var(--chart-text)' }}>
        Nəticələr bu aktivin yüklənmiş {result.bars} bağlanmış şamı üzrədir ({TF_LABEL[result.tf]}), komissiya
        ({settings.feePct}%/tərəf) və sürüşmə ({settings.slippagePct}%) çıxılmaqla, giriş növbəti şamın açılışında.
        Eyni şamda SL və TP toxunarsa SL əvvəl sayılır (konservativ).
        {lowSample && <b> Əməliyyat sayı {MIN_TRADES_FOR_CONFIDENCE}-dan azdır — statistik olaraq etibarlı deyil.</b>}
        {' '}Keçmiş nəticə gələcək nəticəyə zəmanət vermir; bir aktiv/TF-də yaxşı nəticə universal deyil.
      </div>

      <StatsBlock st={st} title="Bütün dövr" />

      <p className="text-[10px] font-semibold uppercase mt-2 mb-0.5" style={{ color: 'var(--chart-text-dim)' }}>In-sample / Out-of-sample (70/30)</p>
      <TestTable rows={[
        { label: 'In-sample', stats: sp.inSample, bars: Math.floor(result.bars * 0.7) },
        { label: 'Out-of-sample', stats: sp.outOfSample, bars: result.bars - Math.floor(result.bars * 0.7) },
      ]} />

      <p className="text-[10px] font-semibold uppercase mt-2 mb-0.5" style={{ color: 'var(--chart-text-dim)' }}>
        Walk-forward seqmentləri · sabitlik {fmtPct(sp.consistency)}
      </p>
      <TestTable rows={sp.folds.map((f, k) => ({ label: `Seqment ${k + 1}`, stats: f.stats, bars: f.to - f.from }))} />
      <p className="text-[10px] mt-1" style={{ color: 'var(--chart-text-dim)' }}>
        Baza parametrlər bu məlumata görə optimallaşdırılmayıb; adaptiv düzəlişlər yalnız keçmiş bağlanmış
        əməliyyatlardan gəlir, ona görə hər seqment öz dövrü üçün "gələcək" kimi qiymətləndirilir.
      </p>

      {sp.byRegime.length > 0 && (
        <>
          <p className="text-[10px] font-semibold uppercase mt-2 mb-0.5" style={{ color: 'var(--chart-text-dim)' }}>Bazar rejiminə görə</p>
          <TestTable rows={sp.byRegime.map(r => ({ label: MARKET_STATE_LABELS[r.key], stats: r.stats, bars: 0 }))} />
        </>
      )}
      {sp.byStrategy.length > 0 && (
        <>
          <p className="text-[10px] font-semibold uppercase mt-2 mb-0.5" style={{ color: 'var(--chart-text-dim)' }}>Strategiyaya görə</p>
          <TestTable rows={sp.byStrategy.map(r => ({ label: STRATEGY_LABELS[r.key], stats: r.stats, bars: 0 }))} />
        </>
      )}

      <div className="flex gap-1.5 mt-3">
        <button type="button" onClick={runTfs}
          className="flex-1 rounded border px-2 py-1 text-[11px]" style={{ borderColor: 'var(--chart-border)', color: 'var(--chart-text)' }}>
          Bütün TF-lərdə test et
        </button>
        <button type="button" onClick={runAssets} disabled={busy}
          className="flex-1 rounded border px-2 py-1 text-[11px]" style={{ borderColor: 'var(--chart-border)', color: 'var(--chart-text)', opacity: busy ? 0.6 : 1 }}>
          {busy ? 'İşləyir…' : `Bütün aktivlərdə (${TF_LABEL[result.tf]})`}
        </button>
      </div>
      {tfRows && (
        <>
          <p className="text-[10px] font-semibold uppercase mt-2 mb-0.5" style={{ color: 'var(--chart-text-dim)' }}>Fərqli timeframe-lər (bu aktiv)</p>
          {tfRows.length ? <TestTable rows={tfRows} /> : <p style={{ color: 'var(--chart-text-dim)' }}>Kifayət qədər məlumat yoxdur</p>}
        </>
      )}
      {assetRows && (
        <>
          <p className="text-[10px] font-semibold uppercase mt-2 mb-0.5" style={{ color: 'var(--chart-text-dim)' }}>
            Fərqli aktivlər ({assetRows.done}/{assetRows.total})
          </p>
          <StatsBlock st={assetRows.pooled} title="Birləşdirilmiş (bütün aktivlər)" />
          <div className="max-h-48 overflow-y-auto"><TestTable rows={assetRows.rows} /></div>
        </>
      )}

      {result.latency.perIndicator.length > 0 && (
        <>
          <p className="text-[10px] font-semibold uppercase mt-3 mb-0.5" style={{ color: 'var(--chart-text-dim)' }}>
            Signal Latency Monitor (siqnaldan neçə şam əvvəl)
          </p>
          {result.latency.perIndicator.slice(0, 12).map(p => (
            <Row key={p.label} label={p.label} value={`${p.avgLead.toFixed(2)} şam · ${p.count}×`} />
          ))}
        </>
      )}

      {recent.length > 0 && (
        <>
          <p className="text-[10px] font-semibold uppercase mt-3 mb-0.5" style={{ color: 'var(--chart-text-dim)' }}>Son əməliyyatlar</p>
          <table className="w-full text-[10px] font-mono">
            <tbody>
              {recent.map(t => (
                <tr key={`${t.id}-${t.open}`} title={`${STRATEGY_LABELS[t.strategy]} · ${MARKET_STATE_LABELS[t.regime]} · bal ${t.score}${t.early ? ' (EARLY)' : ''}`}>
                  <td style={{ color: t.side === 'long' ? GREEN : RED }}>{t.side === 'long' ? 'L' : 'S'}</td>
                  <td>{formatPrice(t.entry)}</td>
                  <td className="truncate max-w-[90px]">{t.open ? 'AÇIQ' : TRADE_STATUS_LABELS[t.finalStatus]}</td>
                  <td className="text-right" style={{ color: t.pnl >= 0 ? GREEN : RED }}>{t.rMultiple.toFixed(2)}R</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
