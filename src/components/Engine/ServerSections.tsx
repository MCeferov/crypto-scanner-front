import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { EngineSettings } from '../../indicators/engine/settings';
import { TF_LABEL, type EngineTf } from '../../indicators/engine/mtf';
import { MARKET_STATE_LABELS, SIGNAL_LABELS, STRATEGY_LABELS, type MarketState, type SignalKind, type StrategyKind } from '../../indicators/engine/types';
import { formatPrice } from '../../utils/formatters';
import {
  ALERT_SIGNAL_KINDS, cancelServerBacktest, createAlertSubscription, createServerBacktest, deleteAlertSubscription,
  EngineApiError, getServerBacktest, listAlertSubscriptions, listServerBacktests, listServerSignals,
  updateAlertSubscription, type AlertSignalKind, type AlertSubscription, type BacktestRunFull, type BacktestRunInfo,
  type LoggedSignal,
} from '../../services/engineApi';
import { StatsBlock, TestTable } from './EngineTester';
import { AMBER, Badge, GREEN, RED, Row } from './ui';

const dim = { color: 'var(--chart-text-dim)' } as const;
const btn = 'rounded border px-2 py-1 text-[11px] disabled:opacity-50';
const btnStyle = { borderColor: 'var(--chart-border)', color: 'var(--chart-text)' } as const;

function errText(err: unknown): string {
  if (err instanceof EngineApiError) {
    if (err.status === 401) return 'Sessiya bitib — yenidən daxil olun';
    if (err.status === 429) return err.message || 'Limitə çatıldı, bir az sonra yenidən cəhd edin';
    return err.message;
  }
  return 'Serverə qoşulmaq alınmadı';
}

const fmtTime = (t: number | string) =>
  new Date(t).toLocaleString(undefined, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

// ───────────────────────── Siqnal jurnalı ─────────────────────────

/**
 * Serverin yazdığı siqnallar (yalnız təsdiqlənmiş şamlar). Cari parametrlərin
 * imzası ilə süzülür — panelin göstərdiyi hesablama ilə eyni siqnallar.
 */
export function ServerSignalLog({ symbol, tf, settingsHash }: { symbol: string; tf: EngineTf; settingsHash: string | null }) {
  const [items, setItems] = useState<LoggedSignal[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [onlyMine, setOnlyMine] = useState(true);
  const reqRef = useRef(0);

  const load = useCallback(async (more: boolean) => {
    const id = ++reqRef.current;
    setLoading(true);
    setError(null);
    try {
      const page = await listServerSignals({
        symbol, interval: tf, settingsHash: onlyMine && settingsHash ? settingsHash : undefined,
        cursor: more ? cursor : null, limit: 15,
      });
      if (id !== reqRef.current) return;
      setItems(prev => (more ? [...prev, ...page.items] : page.items));
      setCursor(page.nextCursor);
    } catch (err) {
      if (id === reqRef.current) setError(errText(err));
    } finally {
      if (id === reqRef.current) setLoading(false);
    }
  }, [symbol, tf, settingsHash, onlyMine, cursor]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setCursor(null); void load(false); }, [symbol, tf, settingsHash, onlyMine]);

  return (
    <div>
      <label className="flex items-center gap-1 text-[10px] mb-1" style={dim}>
        <input type="checkbox" checked={onlyMine} onChange={e => setOnlyMine(e.target.checked)} disabled={!settingsHash} />
        yalnız cari parametrlərlə ({settingsHash ? settingsHash.slice(0, 8) : 'server nəticəsi yoxdur'})
      </label>
      {error && <p className="text-[10px]" style={{ color: RED }}>{error}</p>}
      {!error && items.length === 0 && !loading && (
        <p className="text-[10px]" style={dim}>
          Bu {TF_LABEL[tf]} üçün hələ yazılmış siqnal yoxdur. Server siqnalları canlı axın açıq olanda (və ya email abunəliyi olduqda) yazır.
        </p>
      )}
      {items.map(s => (
        <div key={s.id} className="py-0.5 border-b" style={{ borderColor: 'var(--chart-border)' }}
          title={`${STRATEGY_LABELS[s.strategy as StrategyKind] ?? s.strategy} · ${MARKET_STATE_LABELS[s.regime as MarketState] ?? s.regime} · preset ${s.preset} · mənbə ${s.source} · yazılıb ${fmtTime(s.createdAt)}`}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px]" style={dim}>{fmtTime(s.barTime)}</span>
            <Badge color={s.side === 'long' ? GREEN : RED} dashed={s.early}>{SIGNAL_LABELS[s.kind as SignalKind] ?? s.kind}</Badge>
            <span className="font-mono text-[10px]">{Math.round(s.score)}{s.source === 'late' ? ' · gec' : ''}</span>
          </div>
          {s.entry != null && (
            <div className="font-mono text-[10px]" style={dim}>
              E {formatPrice(s.entry)} · SL {s.stopLoss != null ? formatPrice(s.stopLoss) : '—'} · TP {[s.tp1, s.tp2, s.tp3].map(v => (v != null ? formatPrice(v) : '—')).join(' / ')}
            </div>
          )}
        </div>
      ))}
      <div className="flex gap-1.5 mt-1">
        <button type="button" className={btn} style={btnStyle} disabled={loading} onClick={() => { setCursor(null); void load(false); }}>
          {loading ? 'Yüklənir…' : 'Yenilə'}
        </button>
        {cursor && (
          <button type="button" className={btn} style={btnStyle} disabled={loading} onClick={() => void load(true)}>Daha çox</button>
        )}
      </div>
    </div>
  );
}

// ───────────────────────── Email bildirişləri ─────────────────────────

const KIND_SHORT: Record<AlertSignalKind, string> = {
  EARLY_LONG: 'Early L', CONFIRMED_LONG: 'Conf. L', EARLY_SHORT: 'Early S', CONFIRMED_SHORT: 'Conf. S',
};

/**
 * Server tərəfli email bildirişləri — səhifə bağlı olanda da işləyir.
 * Abunəlik CARİ parametrlərlə yaradılır (sonradan dəyişsəniz yeni abunəlik lazımdır).
 */
export function EmailAlerts({ symbol, tf, settings }: { symbol: string; tf: EngineTf; settings: EngineSettings }) {
  const [subs, setSubs] = useState<AlertSubscription[] | null>(null);
  const [verified, setVerified] = useState(true);
  const [kinds, setKinds] = useState<AlertSignalKind[]>(['CONFIRMED_LONG', 'CONFIRMED_SHORT']);
  const [minScore, setMinScore] = useState(70);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await listAlertSubscriptions();
      setSubs(r.items);
      setVerified(r.emailVerified);
    } catch (err) {
      setMsg({ text: errText(err), ok: false });
      setSubs([]);
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const create = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await createAlertSubscription(symbol, tf, kinds, minScore, settings);
      setMsg({ text: `${symbol} · ${TF_LABEL[tf]} üçün bildiriş aktivdir`, ok: true });
      await refresh();
    } catch (err) {
      setMsg({ text: errText(err), ok: false });
    } finally {
      setBusy(false);
    }
  };

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setMsg(null);
    try { await fn(); await refresh(); } catch (err) { setMsg({ text: errText(err), ok: false }); } finally { setBusy(false); }
  };

  return (
    <div>
      <p className="text-[10px] mb-1" style={dim}>
        Server şam bağlananda siqnal yaranarsa email göndərir — səhifə bağlı olsa belə. Hər siqnal üçün bir email,
        saatda ən çox 20. Abunəlik hazırkı parametrlərlə hesablanır.
      </p>
      {!verified && <p className="text-[10px] mb-1" style={{ color: AMBER }}>Email ünvanınız təsdiqlənməyib — bildiriş göndərilə bilməz.</p>}
      <div className="flex flex-wrap gap-1.5 mb-1">
        {ALERT_SIGNAL_KINDS.map(k => (
          <label key={k} className="flex items-center gap-1 text-[10px]">
            <input type="checkbox" checked={kinds.includes(k)}
              onChange={e => setKinds(prev => (e.target.checked ? [...prev, k] : prev.filter(x => x !== k)))} />
            {KIND_SHORT[k]}
          </label>
        ))}
      </div>
      <div className="flex items-center gap-1.5 mb-1">
        <span className="text-[10px]" style={dim}>Min. skor</span>
        <input type="number" min={0} max={100} value={minScore} onChange={e => setMinScore(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
          className="w-14 rounded px-1 py-0.5 text-[11px] border" style={{ borderColor: 'var(--chart-border)', background: 'var(--chart-bg)', color: 'var(--chart-text)' }} />
        <button type="button" className={btn} style={btnStyle} disabled={busy || kinds.length === 0 || !verified} onClick={() => void create()}>
          {symbol} · {TF_LABEL[tf]} üçün aktiv et
        </button>
      </div>
      {msg && <p className="text-[10px] mb-1" style={{ color: msg.ok ? GREEN : RED }}>{msg.text}</p>}
      {subs === null ? <p className="text-[10px]" style={dim}>Yüklənir…</p> : subs.length === 0 ? (
        <p className="text-[10px]" style={dim}>Aktiv abunəlik yoxdur.</p>
      ) : subs.map(s => (
        <div key={s.id} className="flex items-center justify-between gap-1 py-0.5 border-b text-[10px]" style={{ borderColor: 'var(--chart-border)', opacity: s.enabled ? 1 : 0.5 }}>
          <span className="truncate" title={`preset ${s.preset}`}>
            {s.symbol} · {TF_LABEL[s.tf as EngineTf] ?? s.tf} · {s.kinds.map(k => KIND_SHORT[k]).join(', ')} · ≥{s.minScore}
          </span>
          <span className="flex gap-1 shrink-0">
            <button type="button" className="underline" disabled={busy} onClick={() => void act(() => updateAlertSubscription(s.id, { enabled: !s.enabled }))}>
              {s.enabled ? 'dayandır' : 'aktiv et'}
            </button>
            <button type="button" className="underline" style={{ color: RED }} disabled={busy} onClick={() => void act(() => deleteAlertSubscription(s.id))}>sil</button>
          </span>
        </div>
      ))}
    </div>
  );
}

// ───────────────────────── Server backtest ─────────────────────────

const BAR_CHOICES = [2000, 5000, 10000, 20000];

/**
 * Uzun tarixçə üzrə backtest serverdə (brauzerdə yüklənmiş ~1000 şamla
 * məhdudlaşmır). Eyni mühərrik, yalnız təsdiqlənmiş şamlar.
 */
export function ServerBacktest({ symbol, tf, settings }: { symbol: string; tf: EngineTf; settings: EngineSettings }) {
  const [bars, setBars] = useState(5000);
  const [runs, setRuns] = useState<BacktestRunInfo[]>([]);
  const [active, setActive] = useState<BacktestRunFull | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshList = useCallback(async () => {
    try { setRuns((await listServerBacktests()).items); } catch { /* siyahı ikinci dərəcəlidir */ }
  }, []);

  const poll = useCallback(async (id: string) => {
    if (pollRef.current) clearTimeout(pollRef.current);
    try {
      const r = await getServerBacktest(id);
      setActive(r);
      if (r.status === 'queued' || r.status === 'running') pollRef.current = setTimeout(() => void poll(id), 1000);
      else void refreshList();
    } catch (err) {
      setError(errText(err));
    }
  }, [refreshList]);

  useEffect(() => {
    void refreshList();
    return () => { if (pollRef.current) clearTimeout(pollRef.current); };
  }, [refreshList]);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await createServerBacktest(symbol, tf, bars, settings);
      void refreshList();
      void poll(r.id);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  const running = active && (active.status === 'queued' || active.status === 'running');

  return (
    <div className="mt-3 pt-2 border-t" style={{ borderColor: 'var(--chart-border)' }}>
      <p className="text-[10px] font-semibold uppercase mb-1" style={dim}>Server backtest (uzun tarixçə)</p>
      <div className="flex items-center gap-1.5 mb-1">
        <select value={bars} onChange={e => setBars(Number(e.target.value))}
          className="rounded px-1.5 py-0.5 text-[11px] border" style={{ borderColor: 'var(--chart-border)', color: 'var(--chart-text)', background: 'var(--chart-bg)' }}>
          {BAR_CHOICES.map(b => <option key={b} value={b}>{b.toLocaleString()} şam</option>)}
        </select>
        <button type="button" className={btn} style={btnStyle} disabled={busy || !!running} onClick={() => void start()}>
          {symbol} · {TF_LABEL[tf]} başla
        </button>
        {running && (
          <button type="button" className={btn} style={{ ...btnStyle, color: RED }} onClick={() => void cancelServerBacktest(active.id).then(() => poll(active.id))}>Ləğv et</button>
        )}
      </div>
      {error && <p className="text-[10px]" style={{ color: RED }}>{error}</p>}

      {active && (
        <div className="mb-2">
          <Row label="Status" value={`${active.status}${running ? ` · ${active.progress}%` : ''}`}
            color={active.status === 'done' ? GREEN : active.status === 'failed' ? RED : AMBER} />
          {active.error && <p className="text-[10px]" style={{ color: RED }}>{active.error}</p>}
          {active.status === 'done' && active.stats && (
            <>
              <p className="text-[10px] mb-1" style={dim}>
                {active.symbol} · {TF_LABEL[active.tf as EngineTf] ?? active.tf} · {active.barsUsed?.toLocaleString()} təsdiqlənmiş şam
                ({active.fromTime ? fmtTime(active.fromTime) : '—'} → {active.toTime ? fmtTime(active.toTime) : '—'}) ·
                {' '}{active.signalsTotal} siqnal · {active.durationMs != null ? `${(active.durationMs / 1000).toFixed(1)} s` : ''}
              </p>
              <StatsBlock st={active.stats} title="Bütün dövr (server)" />
              {active.split && (
                <TestTable rows={[
                  { label: 'In-sample', stats: active.split.inSample, bars: 0 },
                  { label: 'Out-of-sample', stats: active.split.outOfSample, bars: 0 },
                  ...active.split.folds.map((f, k) => ({ label: `Seqment ${k + 1}`, stats: f.stats, bars: f.to - f.from })),
                ]} />
              )}
              <p className="text-[10px] mt-1" style={dim}>
                Keçmiş nəticə gələcəyə zəmanət vermir. Nəticə yalnız bu parametrlər üçündür (imza {active.settingsHash.slice(0, 8)}).
              </p>
            </>
          )}
        </div>
      )}

      {runs.length > 0 && (
        <>
          <p className="text-[10px] mt-1 mb-0.5" style={dim}>Son işlər</p>
          {runs.slice(0, 6).map(r => (
            <button key={r.id} type="button" onClick={() => void poll(r.id)}
              className="w-full flex justify-between text-[10px] font-mono py-0.5 border-b text-left" style={{ borderColor: 'var(--chart-border)' }}>
              <span>{r.symbol} {r.tf} · {r.bars}</span>
              <span style={{ color: r.status === 'done' ? GREEN : r.status === 'failed' ? RED : AMBER }}>{r.status}</span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
