import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMarket, type CoinData } from '../../context/MarketContext';
import { publishEngineOverlay } from '../../indicators/engine/overlay';
import { useEngineSettings } from '../../indicators/engine/store';
import { applyExecPreset } from '../../indicators/engine/settings';
import { useEngineAlerts, useEngineRun, klinesForTf, type LiveKline } from '../../hooks/useEngine';
import {
  computeMtfTable, isEngineTf, higherTfs, MTF_ORDER, TF_LABEL, TF_MS, type EngineTf,
} from '../../indicators/engine/mtf';
import {
  GROUP_KEYS, GROUP_LABELS, MARKET_STATE_LABELS, REGIME_FLAG_LABELS, SIGNAL_LABELS,
  STRATEGY_LABELS, TRADE_STATUS_LABELS, gradeOf,
} from '../../indicators/engine/types';
import { DIVERGENCE_LABELS } from '../../indicators/engine/divergence';
import { batchKlinesFromServer, toKlineAssetRef } from '../../services/klineBatchApi';
import { formatPrice } from '../../utils/formatters';
import { EngineTester } from './EngineTester';
import { EngineSettingsForm } from './EngineSettingsForm';
import { EmailAlerts, ServerBacktest, ServerSignalLog } from './ServerSections';
import { useServerEngine } from '../../hooks/useServerEngine';
import { useEngineSettingsSync } from '../../indicators/engine/settingsSync';
import { AMBER, Badge, Dot, GREEN, RED, Row, ScoreBar, Section, Select, fmtMoney } from './ui';

interface Props {
  coin: CoinData;
  live: LiveKline | null;
  /** Qrafikdə hazırda seçilmiş interval (paneli sinxron saxlamaq üçün) */
  chartInterval: string | null;
}

/** Bir TF üçün məlumat köhnəlibmi (son bağlanmış şamdan sonra yeni şam bağlanmalı idi) */
function isStale(arr: { openTime: number }[] | undefined, tf: EngineTf, now: number): boolean {
  if (!arr || arr.length < 100) return true;
  const last = arr[arr.length - 1];
  return now - last.openTime > 2 * TF_MS[tf] + 15_000;
}

const SOURCE_KEY = 'engine:source';
type SourcePref = 'auto' | 'browser';
function loadSourcePref(): SourcePref {
  try { return localStorage.getItem(SOURCE_KEY) === 'browser' ? 'browser' : 'auto'; } catch { return 'auto'; }
}

/** Kripto aktivin Binance cütü (cədvəldə symbol "BTC" kimi saxlanır) */
export function serverSymbolOf(coin: CoinData): string | null {
  if (coin.type !== 'crypto') return null;
  const s = coin.symbol.toUpperCase();
  return s.endsWith('USDT') ? s : `${s}USDT`;
}

/**
 * Server nəticəsi ilə render xətası olarsa (məs. gözlənilməz JSON forması)
 * panel sınmasın: bu sessiyada brauzer hesablamasına keçilir.
 */
class PanelBoundary extends React.Component<
  { onServerError: () => void; serverBroken: boolean; children: React.ReactNode },
  { error: boolean }
> {
  state = { error: false };
  static getDerivedStateFromError() { return { error: true }; }
  componentDidCatch() { if (!this.props.serverBroken) this.props.onServerError(); }
  componentDidUpdate(prev: { serverBroken: boolean }) {
    if (!prev.serverBroken && this.props.serverBroken && this.state.error) this.setState({ error: false });
  }
  render() {
    if (this.state.error) {
      return <div className="p-3 text-xs" style={{ color: 'var(--chart-text-dim)' }}>Panel göstərilə bilmədi. Səhifəni yeniləyin.</div>;
    }
    return this.props.children;
  }
}

export function EnginePanel(props: Props) {
  const [serverBroken, setServerBroken] = useState(false);
  return (
    <PanelBoundary serverBroken={serverBroken} onServerError={() => setServerBroken(true)}>
      <EnginePanelInner {...props} serverBroken={serverBroken} />
    </PanelBoundary>
  );
}

function EnginePanelInner({ coin, live, chartInterval, serverBroken }: Props & { serverBroken: boolean }) {
  const { getAssetKlines, syncAssetKlines, coins } = useMarket();
  const [settings, setSettings] = useEngineSettings();
  const [followChart, setFollowChart] = useState(true);
  const [manualTf, setManualTf] = useState<EngineTf>('15m');
  const [loadingTf, setLoadingTf] = useState(false);

  const tf: EngineTf = followChart && chartInterval && isEngineTf(chartInterval) ? chartInterval : manualTf;

  // coin obyekti hər klines sinxronunda yenilənir → keşi yenidən oxu
  const klineMap = useMemo(() => getAssetKlines(coin.id), [coin, getAssetKlines]);
  const localResult = useEngineRun(klineMap, tf, settings, live);

  // Server (təsdiqlənmiş şamlar, canlı SSE) — yalnız kripto və SAFE rejimdə.
  // FAST rejim formalaşan şamı hesablayır, bu yalnız brauzerdə mümkündür.
  const [sourcePref, setSourcePrefState] = useState<SourcePref>(loadSourcePref);
  const setSourcePref = (v: SourcePref) => {
    setSourcePrefState(v);
    try { localStorage.setItem(SOURCE_KEY, v); } catch { /* ignore */ }
  };
  const serverSymbol = serverSymbolOf(coin);
  const serverWanted = !!serverSymbol && settings.repaintMode === 'safe' && sourcePref === 'auto' && !serverBroken;
  const server = useServerEngine(serverSymbol, tf, settings, serverWanted);
  // Axın səssizcə ilişibsə (növbəti şam çoxdan bağlanmalı idi) köhnə nəticə göstərilmir
  const serverFresh = server.lastOpenTime != null && Date.now() < server.lastOpenTime + 2 * TF_MS[tf] + 30_000;
  const useServer = serverWanted && !!server.result?.ok && serverFresh
    && (server.status === 'live' || server.status === 'reconnecting' || server.status === 'delayed');
  const result = useServer ? server.result : localResult;
  const sync = useEngineSettingsSync();
  const alerts = useEngineAlerts(result, coin.baseAsset || coin.symbol, settings);

  // Siqnalları qrafikə ötür (yalnız panelin TF-i qrafiklə eynidirsə çəkilir)
  useEffect(() => {
    if (!settings.chartMarkers || !result?.ok) {
      publishEngineOverlay(null);
      return;
    }
    const ot = result.openTrade;
    publishEngineOverlay({
      tf,
      markers: result.signals.slice(-200).map(sg => ({
        time: sg.time,
        kind: sg.kind,
        price: sg.plan?.entry ?? 0,
        score: sg.score,
      })).filter(m => m.price > 0),
      trade: ot ? {
        side: ot.record.side,
        entry: ot.record.entry,
        stop: ot.stop,
        tp: ot.record.tp.filter((_, i) => !ot.record.tpHit[i]),
      } : null,
    });
  }, [result, tf, settings.chartMarkers]);
  useEffect(() => () => publishEngineOverlay(null), []);

  // Panelin TF-i + HTF-lər köhnəlibsə serverdən yenilə (kripto keşi yalnız
  // açılışda yüklənir; qrafikdə olmayan TF-lər əks halda donub qalırdı).
  const fetchingRef = useRef(false);
  useEffect(() => {
    const refresh = async () => {
      // Gizli tab-da sorğu göndərmə — cədvəlin ümumi yeniləməsi də dayanır
      if (fetchingRef.current || document.hidden) return;
      const map = getAssetKlines(coin.id);
      const now = Date.now();
      const need = [tf === '3m' ? '1m' : tf, ...higherTfs(tf, MTF_ORDER as unknown as string[])]
        .filter(t => t !== '3m')
        .filter(t => isEngineTf(t) && isStale(map?.[t], t, now));
      if (!need.length) return;
      fetchingRef.current = true;
      setLoadingTf(true);
      try {
        const res = await batchKlinesFromServer([toKlineAssetRef(coin)], need, false);
        const k = res.get(coin.id);
        if (k) syncAssetKlines(coin.id, k);
      } catch { /* növbəti dövrədə yenidən */ } finally {
        fetchingRef.current = false;
        setLoadingTf(false);
      }
    };
    void refresh();
    const id = setInterval(() => { void refresh(); }, 30_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coin.id, tf]);

  const mtfRows = useMemo(() => (klineMap ? computeMtfTable(klineMap, Date.now()) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [klineMap]);

  const tfSelect = (
    <div className="flex items-center gap-1.5 px-3 py-2 border-b flex-wrap" style={{ borderColor: 'var(--chart-border)' }}>
      <select
        className="rounded px-1.5 py-0.5 text-[11px] border"
        style={{ borderColor: 'var(--chart-border)', color: 'var(--chart-text)', background: 'var(--chart-bg)' }}
        value={tf}
        onChange={e => { setFollowChart(false); setManualTf(e.target.value as EngineTf); }}
      >
        {MTF_ORDER.map(t => <option key={t} value={t}>{TF_LABEL[t]}</option>)}
      </select>
      <label className="flex items-center gap-1 text-[10px]" style={{ color: 'var(--chart-text-dim)' }}>
        <input type="checkbox" checked={followChart} onChange={e => setFollowChart(e.target.checked)} />
        qrafiklə
      </label>
      <button
        type="button"
        onClick={() => setSettings({ repaintMode: settings.repaintMode === 'safe' ? 'fast' : 'safe' })}
        className="rounded px-1.5 py-0.5 text-[10px] font-bold border"
        style={{
          borderColor: settings.repaintMode === 'safe' ? GREEN : AMBER,
          color: settings.repaintMode === 'safe' ? GREEN : AMBER,
        }}
        title={settings.repaintMode === 'safe'
          ? 'SAFE: yalnız bağlanmış şam. Təsdiqlənmiş siqnal sonradan dəyişmir.'
          : 'FAST: formalaşan şam da hesablanır — siqnal şam bağlanana qədər geri çəkilə bilər.'}
      >
        {settings.repaintMode === 'safe' ? 'SAFE' : 'FAST'}
      </button>
      <span className="text-[10px] uppercase" style={{ color: 'var(--chart-text-dim)' }}>{settings.execMode}</span>
      {serverSymbol && (
        <button
          type="button"
          onClick={() => setSourcePref(sourcePref === 'auto' ? 'browser' : 'auto')}
          className="rounded px-1.5 py-0.5 text-[10px] font-bold border"
          style={{ borderColor: useServer ? GREEN : 'var(--chart-border)', color: useServer ? GREEN : 'var(--chart-text-dim)' }}
          title={useServer
            ? `SERVER: təsdiqlənmiş şamlar, canlı axın (${server.status}). Mühərrik imzası ${server.serverHash?.slice(0, 8)} = brauzer. Klikləyin: yalnız brauzer.`
            : sourcePref === 'browser' ? 'BRAUZER: hesablama bu cihazda. Klikləyin: server.'
            : settings.repaintMode === 'fast' ? 'FAST rejim yalnız brauzerdə hesablanır (server yalnız bağlanmış şamlarla işləyir).'
            : server.status === 'mismatch' ? `Server mühərrik versiyası fərqlidir (${server.serverHash?.slice(0, 8)} ≠ ${__ENGINE_HASH__.slice(0, 8)}) — brauzer hesablaması.`
            : server.status === 'failed' ? `Server axını açılmadı (${server.error ?? 'xəta'}) — brauzer hesablaması.`
            : serverBroken ? 'Server nəticəsi göstərilə bilmədi — brauzer hesablaması.'
            : 'Serverə qoşulur… hələlik brauzer hesablaması.'}
        >
          {useServer ? `SERVER${server.status === 'live' ? ' ●' : ' …'}` : 'BRAUZER'}
        </button>
      )}
      {loadingTf && <span className="text-[10px]" style={{ color: 'var(--chart-text-dim)' }}>yenilənir…</span>}
    </div>
  );

  if (!result || !result.ok || !result.state) {
    const have = klinesForTf(klineMap, tf).length;
    return (
      <div className="text-xs" style={{ color: 'var(--chart-text)' }}>
        {tfSelect}
        <div className="p-3" style={{ color: 'var(--chart-text-dim)' }}>
          {result?.reason ?? `${TF_LABEL[tf]} üçün kifayət qədər şam yoxdur (${have}). Məlumat yüklənir və ya bu TF bu aktiv üçün mövcud deyil.`}
        </div>
      </div>
    );
  }

  const s = result.state;
  const sig = s.signal;
  const lead = s.leadSide;
  const leadEval = lead === 'long' ? s.long : lead === 'short' ? s.short : null;
  const grade = leadEval ? gradeOf(leadEval.score) : null;
  const trade = result.openTrade;
  const planView = trade?.plan ?? sig?.plan ?? s.hypotheticalPlan;
  const moneyView = trade?.money ?? sig?.money ?? s.hypotheticalMoney;
  const planIsHypo = !trade && !sig;
  const sideColor = (side: 'long' | 'short' | null) => (side === 'long' ? GREEN : side === 'short' ? RED : 'var(--chart-text-dim)');

  const statusBadge = (() => {
    if (sig) {
      return (
        <Badge color={sideColor(sig.side)} dashed={sig.early}>
          {SIGNAL_LABELS[sig.kind]} {sig.score}{sig.forming ? ' · FAST' : ''}
        </Badge>
      );
    }
    if (s.status !== 'NONE' && lead) {
      return <Badge color={sideColor(lead)} dashed>{s.status === 'EARLY' ? 'EARLY' : 'CONFIRMED'} şərtləri ({lead.toUpperCase()})</Badge>;
    }
    return <span className="text-[11px]" style={{ color: 'var(--chart-text-dim)' }}>Yeni siqnal yoxdur</span>;
  })();

  const lastSignals = [...result.signals].reverse().slice(0, 6);
  const compact = settings.compact;

  return (
    <div className="text-xs" style={{ color: 'var(--chart-text)' }}>
      {tfSelect}

      <div className="px-3 py-2 border-b space-y-1" style={{ borderColor: 'var(--chart-border)' }}>
        <div className="flex items-center justify-between gap-2">
          {statusBadge}
          {grade && <span className="text-[10px] font-semibold" style={{ color: sideColor(lead) }}>{grade}</span>}
        </div>
        {s.forming && (
          <p className="text-[10px]" style={{ color: AMBER }}>
            FAST rejim: son şam hələ bağlanmayıb — göstərilən siqnal ilkin xarakterlidir və geri çəkilə bilər.
            Təsdiqlənmiş siqnal yalnız şam bağlananda yaranır.
          </p>
        )}
        {settings.newsBlock && <p className="text-[10px]" style={{ color: RED }}>Xəbər filtri aktivdir — yeni siqnallar bloklanıb.</p>}
      </div>

      <Section title="Bazar analizi">
        <Row label="Trend" value={s.trendDir === 1 ? '▲ Yüksəliş' : s.trendDir === -1 ? '▼ Eniş' : '— Yatay/zəif'}
          color={s.trendDir === 1 ? GREEN : s.trendDir === -1 ? RED : undefined} />
        <Row label="Bazar vəziyyəti" value={MARKET_STATE_LABELS[s.regime.state]} />
        <Row label="Rejim bayraqları" value={s.regime.flags.map(f => REGIME_FLAG_LABELS[f]).join(', ') || '—'} />
        <Row label="Volatillik" value={`ATR ${s.atrPct.toFixed(2)}% · ${s.regime.atrRatio.toFixed(2)}× norma`}
          color={s.regime.atrRatio > 2.5 ? RED : s.regime.atrRatio > 1.5 ? AMBER : undefined} />
        <Row label="Aktiv strategiya" value={STRATEGY_LABELS[s.strategy]} />
        <Row label="Struktur" value={s.structure} />
        <Row label="ADX" value={s.regime.adx.toFixed(1)} />
        {s.recentDivergences.length > 0 && (
          <Row label="Divergence" value={s.recentDivergences.slice(-2).map(d => `${DIVERGENCE_LABELS[d.kind]} (${d.oscillators.join('/')})`).join('; ')} />
        )}
      </Section>

      <Section title="Siqnal analizi">
        <ScoreBar label="LONG Score" value={s.longScore} color={GREEN} marker={s.threshold} />
        <ScoreBar label="SHORT Score" value={s.shortScore} color={RED} marker={s.threshold} />
        <Row label="Hədd (adaptiv)" value={`${s.threshold} · EARLY ≥ ${s.threshold - settings.earlyOffset}`} />
        <Row label="Sinxronizasiya" value={leadEval ? `${Math.round(leadEval.syncScore)}%` : '—'} />
        <Row label="Siqnal keyfiyyəti" value={grade ?? '< 50 (siqnal yoxdur)'} />
        <Row label="Cari gecikmə" value={result.latency.currentDelay !== null ? `${result.latency.currentDelay} şam` : leadEval?.hasTrigger ? `${leadEval.earliestAge} şam` : '—'} />
        <Row label="Orta gecikmə (tarix)" value={`${result.latency.avgDelay.toFixed(2)} şam`} />
        <Row label="Ən erkən / ən gec indikator" value={`${result.latency.fastest ?? '—'} / ${result.latency.slowest ?? '—'}`} />
        <Row label="Status" value={s.status} color={s.status === 'CONFIRMED' ? sideColor(lead) : s.status === 'EARLY' ? AMBER : undefined} />
        {leadEval && leadEval.contributors.length > 0 && (
          <p className="mt-1 text-[10px]" style={{ color: 'var(--chart-text-dim)' }}>
            Təsdiqləyənlər: {leadEval.contributors.map(c => `${c.label} (${c.age === 0 ? 'indi' : `${c.age} şam əvvəl`})`).join(', ')}
          </p>
        )}
        {leadEval && (
          <p className="mt-1 text-[10px]" style={{ color: 'var(--chart-text-dim)' }}>
            Strategiya şərtləri: {(['trend', 'reversal', 'breakout'] as const).map(k => `${STRATEGY_LABELS[k]} ${leadEval.gates[k] ? '✓' : '✗'}`).join(' · ')}
          </p>
        )}
        {leadEval && leadEval.penalties.length > 0 && (
          <div className="mt-1">
            {leadEval.penalties.map(p => (
              <div key={p.label} className="text-[10px]" style={{ color: p.block ? RED : AMBER }}>
                {p.block ? '⛔' : `−${p.points}`} {p.label}
              </div>
            ))}
          </div>
        )}
        <p className="mt-1 text-[10px]" style={{ color: 'var(--chart-text-dim)' }}>
          Bal texniki uyğunluq göstəricisidir, qazanma ehtimalı DEYİL.
        </p>
      </Section>

      {!compact && (
        <Section title="Qərar qrupları (L / S · çəki)" defaultOpen={false}>
          {GROUP_KEYS.map(g => {
            const gr = s.groups[g];
            return (
              <div key={g} className="flex items-center gap-2 py-0.5" style={{ opacity: gr.active ? 1 : 0.4 }}>
                <span className="w-24 truncate" style={{ color: 'var(--chart-text-dim)' }}>{GROUP_LABELS[g]}</span>
                <div className="flex-1 flex gap-0.5 h-1.5">
                  <div className="flex-1 rounded overflow-hidden" style={{ background: 'var(--chart-border)' }}>
                    <div className="h-full" style={{ width: `${gr.long * 100}%`, background: GREEN }} />
                  </div>
                  <div className="flex-1 rounded overflow-hidden" style={{ background: 'var(--chart-border)' }}>
                    <div className="h-full" style={{ width: `${gr.short * 100}%`, background: RED }} />
                  </div>
                </div>
                <span className="w-8 text-right font-mono text-[10px]">{gr.active ? gr.weight.toFixed(1) : 'off'}</span>
              </div>
            );
          })}
        </Section>
      )}

      {!compact && (
        <Section title="İndikator statusu" defaultOpen={false}>
          {s.indicators.map(ind => (
            <div key={ind.key} className="flex items-center justify-between gap-2 py-0.5">
              <span className="flex items-center gap-1.5" style={{ color: 'var(--chart-text-dim)' }}><Dot bias={ind.bias} />{ind.label}</span>
              <span className="font-mono text-[10px] text-right">{ind.value}</span>
            </div>
          ))}
        </Section>
      )}

      <Section title={planIsHypo ? 'Əməliyyat məlumatı (hipotetik)' : 'Əməliyyat məlumatı'}>
        {trade && (
          <Row label="Status" value={TRADE_STATUS_LABELS[trade.status]} color={sideColor(trade.record.side)} />
        )}
        {planView && moneyView ? (
          <>
            <Row label="İstiqamət" value={planView.side.toUpperCase()} color={sideColor(planView.side)} />
            <Row label="Entry" value={formatPrice(planView.entry)} />
            <Row label="Stop Loss" value={`${formatPrice(trade?.stop ?? planView.stopLoss)}${planView.slSource === 'structure' ? ' · struktur' : ' · ATR'}`} color={RED} />
            {planView.tp.map((t, k) => (
              <Row key={k} label={`TP${k + 1} (${planView.rr[k].toFixed(2)}R)`} value={formatPrice(t)}
                color={trade?.record.tpHit[k] ? GREEN : undefined} />
            ))}
            <Row label="R:R (çəkili / S/R ilə)" value={`${planView.plannedRr.toFixed(2)} / ${planView.effectiveRr.toFixed(2)}`}
              color={planView.rrTooLow ? RED : undefined} />
            <Row label="Risk məbləği" value={`${fmtMoney(moneyView.slNetLoss)} (${moneyView.actualRiskPct.toFixed(2)}%)`} />
            <Row label="Mövqe ölçüsü" value={`${moneyView.quantity.toPrecision(5)} · ${fmtMoney(moneyView.notional)}`} />
            <Row label="Tələb olunan marja" value={fmtMoney(moneyView.requiredMargin)} />
            <Row label="Ekspozisiya" value={`${moneyView.exposure.toFixed(2)}× balans`} />
            {moneyView.tpNet.map((v, k) => (
              <Row key={k} label={`TP${k + 1} xalis`} value={`${fmtMoney(v)} · ${moneyView.netRr[k].toFixed(2)}R`} color={GREEN} />
            ))}
            <Row label="Partial TP ilə tam hədəf" value={fmtMoney(moneyView.fullTargetNet)} />
            <Row label="SL xalis itki" value={fmtMoney(-moneyView.slNetLoss)} color={RED} />
            <Row label="Komissiya (giriş+SL)" value={fmtMoney(moneyView.totalFeesAtSl)} />
            {moneyView.liquidationPrice !== null && <Row label="Təxmini likvidasiya" value={formatPrice(moneyView.liquidationPrice)} color={AMBER} />}
            {trade && trade.status !== 'PENDING_ENTRY' && <Row label="Realizə olunmamış" value={fmtMoney(trade.unrealized)} />}
            {[...planView.notes, ...moneyView.warnings].map(n => (
              <p key={n} className="text-[10px] mt-0.5" style={{ color: AMBER }}>• {n}</p>
            ))}
            {planIsHypo && (
              <p className="text-[10px] mt-1" style={{ color: 'var(--chart-text-dim)' }}>
                Aktiv siqnal yoxdur — bu, {planView.side.toUpperCase()} tərəfi üçün yalnız hesablama nümunəsidir, giriş tövsiyəsi deyil.
              </p>
            )}
          </>
        ) : (
          <p style={{ color: 'var(--chart-text-dim)' }}>Üstün tərəf yoxdur — plan hesablanmadı.</p>
        )}
      </Section>

      <Section title="Multi-Timeframe (bağlanmış şamlar)">
        <div className="grid grid-cols-4 gap-1">
          {mtfRows.map(r => (
            <div key={r.tf} className="rounded border px-1 py-1 text-center"
              style={{ borderColor: 'var(--chart-border)', opacity: r.available ? 1 : 0.4 }}
              title={r.available ? `RSI ${r.rsi?.toFixed(0) ?? '—'} · ADX ${r.adx?.toFixed(0) ?? '—'} · ${r.closedBars} şam` : 'Məlumat yoxdur'}>
              <div className="text-[10px]" style={{ color: 'var(--chart-text-dim)' }}>{TF_LABEL[r.tf]}</div>
              <div className="font-bold" style={{ color: r.dir === 1 ? GREEN : r.dir === -1 ? RED : 'var(--chart-text-dim)' }}>
                {!r.available ? '·' : r.dir === 1 ? '▲' : r.dir === -1 ? '▼' : '—'}
              </div>
            </div>
          ))}
        </div>
        <p className="text-[10px] mt-1" style={{ color: 'var(--chart-text-dim)' }}>
          Mühərrikdə istifadə olunan HTF: {result.htfUsed.map(t => TF_LABEL[t]).join(', ') || 'yoxdur'} — yalnız bağlanmış HTF şamları
          (lookahead yoxdur). HTF girişi gecikdirmir, yalnız çəkili qrupdur.
        </p>
      </Section>

      <Section title="Adaptiv parametrlər" defaultOpen={!compact}>
        <Row label="Sinxron pəncərə" value={`${s.window} şam (baza ${settings.syncWindow}, ${settings.syncWindowMin}–${settings.syncWindowMax})`} />
        <Row label="Siqnal həddi" value={`${s.threshold} (baza ${settings.minScore}, ${settings.minScoreMin}–${settings.minScoreMax})`} />
        <Row label="ATR vuruğu (SL)" value={`${s.atrMult.toFixed(2)} (${settings.atrMultMin}–${settings.atrMultMax})`} />
        <Row label="Performans düzəlişi" value={(['trend', 'reversal', 'breakout'] as const).map(k => `${k[0].toUpperCase()}${s.adaptive.perfAdj[k] >= 0 ? '+' : ''}${s.adaptive.perfAdj[k]}`).join(' ')} />
        {s.adaptive.tightened.length > 0 && (
          <p className="text-[10px]" style={{ color: AMBER }}>
            Zəif nəticəyə görə sərtləşdirilib: {s.adaptive.tightened.map(k => STRATEGY_LABELS[k]).join(', ')}
          </p>
        )}
        <Row label="Adaptivlik" value={settings.adaptive ? 'aktiv' : 'söndürülüb'} />
      </Section>

      <Section title="Son siqnallar" defaultOpen={!compact}>
        {lastSignals.length === 0 ? <p style={{ color: 'var(--chart-text-dim)' }}>Siqnal yoxdur</p> : lastSignals.map(x => (
          <div key={`${x.bar}-${x.kind}`} className="flex items-center justify-between gap-2 py-0.5"
            title={[...x.contributors.map(c => `${c.label}: ${c.age} şam`), ...x.reasons].join('\n')}>
            <span className="font-mono text-[10px]" style={{ color: 'var(--chart-text-dim)' }}>
              {new Date(x.time).toLocaleString(undefined, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
            </span>
            <Badge color={sideColor(x.side)} dashed={x.early}>{SIGNAL_LABELS[x.kind]}</Badge>
            <span className="font-mono text-[10px]">{x.score}</span>
          </div>
        ))}
      </Section>

      <Section title={`Alert jurnalı (${alerts.length})`} defaultOpen={false}>
        {alerts.length === 0 ? (
          <p style={{ color: 'var(--chart-text-dim)' }}>Bu sessiyada alert olmayıb. Bu alert-lər yalnız səhifə açıq olanda işləyir — səhifə bağlı olanda üçün "Email bildirişləri" bölməsinə baxın.</p>
        ) : alerts.map((a, k) => (
          <p key={k} className="text-[10px] py-0.5 border-b" style={{ borderColor: 'var(--chart-border)', color: a.fast ? AMBER : 'var(--chart-text)' }}>
            {new Date(a.at).toLocaleTimeString()} — {a.text}
          </p>
        ))}
      </Section>

      {serverSymbol && (
        <Section title="Siqnal jurnalı (server)" defaultOpen={false}>
          <ServerSignalLog symbol={serverSymbol} tf={tf} settingsHash={server.settingsHash} />
        </Section>
      )}

      {serverSymbol && (
        <Section title="Email bildirişləri" defaultOpen={false}>
          <EmailAlerts symbol={serverSymbol} tf={tf} settings={settings} />
        </Section>
      )}

      <Section title="Strategy Tester" defaultOpen={false}>
        {klineMap && (
          <EngineTester result={result} settings={settings} klineMap={klineMap} coins={coins} getAssetKlines={getAssetKlines} />
        )}
        {serverSymbol && <ServerBacktest symbol={serverSymbol} tf={tf} settings={settings} />}
      </Section>

      <Section title="Parametrlər" defaultOpen={false}>
        {sync.state !== 'off' && (
          <p className="text-[10px] mb-1" style={{ color: sync.state === 'error' ? AMBER : 'var(--chart-text-dim)' }}>
            {sync.state === 'loading' ? 'Profil yüklənir…'
              : sync.state === 'saving' ? 'Hesaba yazılır…'
              : sync.state === 'synced' ? `Hesabınızda saxlanılıb (v${sync.version}) — bütün cihazlarda eyni`
              : sync.message}
            {sync.state === 'synced' && sync.message ? ` · ${sync.message}` : ''}
          </p>
        )}
        <EngineSettingsForm s={settings} set={setSettings} />
      </Section>

      <div className="px-3 py-2 text-[10px] leading-snug" style={{ color: 'var(--chart-text-dim)' }}>
        <Select label="Execution" value={settings.execMode}
          options={[{ value: 'aggressive', label: 'Aggressive' }, { value: 'balanced', label: 'Balanced' }, { value: 'conservative', label: 'Conservative' }]}
          onChange={v => setSettings(applyExecPreset(settings, v))} />
        <p className="mt-1">
          Xəbərlər avtomatik aşkarlanmır — mühüm xəbərdən əvvəl Parametrlər → "Xəbər filtri" ilə siqnalları əl ilə bloklayın.
          Bu alət maliyyə məsləhəti deyil.
        </p>
      </div>
    </div>
  );
}
