import type { SeriesMarker, UTCTimestamp } from 'lightweight-charts';
import type { Kline } from '../services/binanceApi';
import type { CompositeConfig, IndicatorSettings } from '../types/chart';
import { buildDirs, hasRealVolume, isKnownKey } from './confluenceSignals';
import { latchDirs, type SignalDir } from './signalLatch';
import { STUDY_BY_KEY } from './library/studies';

/**
 * "Siqnal Cəmi" — kompozit indikator.
 *
 * Seçilmiş hər indikatorun cari istiqaməti (AL = +1, SAT = −1, neytral = 0)
 * mövcud confluence mühərrikinin İSTİFADƏ ETDİYİ EYNİ qaydalarla alınır
 * (buildDirs + latchDirs) — yəni qrafikdə RSI/MACD-nin göstərdiyi BUY/SELL ilə
 * eynidir. Sonra səslər toplanır:
 *
 *   skor = 100 × (AL sayı − SAT sayı) / iştirakçı sayı      → −100 … +100
 *
 *   skor ≥  strongLevel → STRONG BUY      skor ≤ −strongLevel → STRONG SELL
 *   skor ≥  buyLevel    → BUY             skor ≤ −buyLevel    → SELL
 *   arada               → neytral
 *
 * Mövcud mühərrik (Qərar mühərriki) və confluence markerləri DƏYİŞMİR — bu
 * ayrıca, müstəqil hesablamadır.
 *
 * Qaydalar: yalnız BAĞLANMIŞ şamlar (repaint yoxdur); marker yalnız səviyyə
 * yeni yarananda (neytral → BUY, BUY → STRONG BUY, BUY → SELL …) qoyulur.
 */

/** 2 = STRONG BUY, 1 = BUY, 0 = neytral, −1 = SELL, −2 = STRONG SELL */
export type CompositeClass = 2 | 1 | 0 | -1 | -2;

export const COMPOSITE_CLASSES: Exclude<CompositeClass, 0>[] = [2, 1, -1, -2];

export const COMPOSITE_LABEL: Record<CompositeClass, string> = {
  2: 'STRONG BUY',
  1: 'BUY',
  0: 'NEUTRAL',
  [-1]: 'SELL',
  [-2]: 'STRONG SELL',
};

export const COMPOSITE_COLOR: Record<CompositeClass, string> = {
  2: '#00c853',
  1: '#26a69a',
  0: '#888888',
  [-1]: '#ef5350',
  [-2]: '#d50000',
};

export interface CompositeEvent {
  index: number;
  time: UTCTimestamp;
  cls: Exclude<CompositeClass, 0>;
  score: number;
  price: number;
}

export interface ClassStats {
  /** Neçə dəfə yaranıb */
  count: number;
  /** Ondan sonra `horizon` şam bağlanıb — yəni ölçülə bilən hallar */
  measured: number;
  /** Qiymət siqnal istiqamətində gedib (%) — measured üzərindən */
  hitRate: number | null;
  /** Orta nəticə, istiqamətə görə (%) — müsbət = siqnal düz çıxıb */
  avgMovePct: number | null;
}

export interface TradeStats {
  trades: number;
  wins: number;
  winRate: number | null;
  avgPct: number | null;
  totalPct: number;
  profitFactor: number | null;
  bestPct: number | null;
  worstPct: number | null;
  /** Hazırda açıq mövqe (son siqnaldan bəri, bağlanmış şamla) */
  open: { dir: 1 | -1; entry: number; pnlPct: number; since: UTCTimestamp } | null;
}

export interface CompositeStats {
  bars: number;
  from: UTCTimestamp | null;
  to: UTCTimestamp | null;
  horizon: number;
  byClass: Record<Exclude<CompositeClass, 0>, ClassStats>;
  /** Hər BUY/STRONG BUY-da LONG, SELL/STRONG SELL-də SHORT; əks siqnalda çevrilir */
  flip: TradeStats;
  /** Yalnız STRONG siqnalda girir, istənilən əks siqnalda çıxır */
  strongOnly: TradeStats;
}

export interface CompositeResult {
  members: string[];
  /** Hər şam üçün skor (null = hələ hesablanmayıb / formalaşan şam) */
  score: (number | null)[];
  cls: CompositeClass[];
  events: CompositeEvent[];
  current: { score: number; cls: CompositeClass; votes: Record<string, SignalDir> } | null;
  stats: CompositeStats;
}

function clampLevel(v: number, fallback: number): number {
  return Number.isFinite(v) ? Math.min(100, Math.max(1, v)) : fallback;
}

/** İştirakçı açarları — naməlum və həcmsiz aktivdə həcm tələb edənlər çıxarılır */
export function compositeMembers(cfg: CompositeConfig, volumeOk: boolean): string[] {
  return Object.keys(cfg.members ?? {}).filter(key => {
    if (!cfg.members[key] || !isKnownKey(key)) return false;
    if (STUDY_BY_KEY[key]?.needsVolume && !volumeOk) return false;
    return true;
  });
}

export function classify(score: number, buyLevel: number, strongLevel: number): CompositeClass {
  const strong = Math.max(buyLevel, strongLevel);
  if (score >= strong) return 2;
  if (score >= buyLevel) return 1;
  if (score <= -strong) return -2;
  if (score <= -buyLevel) return -1;
  return 0;
}

function emptyTrades(): TradeStats {
  return {
    trades: 0, wins: 0, winRate: null, avgPct: null, totalPct: 0,
    profitFactor: null, bestPct: null, worstPct: null, open: null,
  };
}

function emptyStats(horizon: number): CompositeStats {
  const c = (): ClassStats => ({ count: 0, measured: 0, hitRate: null, avgMovePct: null });
  return {
    bars: 0, from: null, to: null, horizon,
    byClass: { 2: c(), 1: c(), [-1]: c(), [-2]: c() } as CompositeStats['byClass'],
    flip: emptyTrades(),
    strongOnly: emptyTrades(),
  };
}

/**
 * Siqnaldan siqnala ticarət simulyasiyası (komissiyasız, bağlanış qiymətilə).
 * `enter(ev)` — bu hadisə yeni mövqe aça bilərmi.
 */
function simulate(
  events: CompositeEvent[],
  lastClose: number | null,
  enter: (ev: CompositeEvent) => boolean,
): TradeStats {
  const out = emptyTrades();
  const results: number[] = [];
  let pos: { dir: 1 | -1; entry: number; since: UTCTimestamp } | null = null;

  for (const ev of events) {
    const dir: 1 | -1 = ev.cls > 0 ? 1 : -1;
    if (pos && pos.dir !== dir) {
      results.push(pos.dir * (ev.price - pos.entry) / pos.entry * 100);
      pos = null;
    }
    if (!pos && enter(ev)) pos = { dir, entry: ev.price, since: ev.time };
  }

  out.trades = results.length;
  if (results.length) {
    const gains = results.filter(r => r > 0);
    const losses = results.filter(r => r <= 0);
    const grossWin = gains.reduce((a, b) => a + b, 0);
    const grossLoss = -losses.reduce((a, b) => a + b, 0);
    out.wins = gains.length;
    out.winRate = (gains.length / results.length) * 100;
    out.totalPct = results.reduce((a, b) => a + b, 0);
    out.avgPct = out.totalPct / results.length;
    out.profitFactor = grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? Infinity : null);
    out.bestPct = Math.max(...results);
    out.worstPct = Math.min(...results);
  }
  if (pos && lastClose !== null) {
    out.open = { ...pos, pnlPct: pos.dir * (lastClose - pos.entry) / pos.entry * 100 };
  }
  return out;
}

export function computeComposite(
  klines: Kline[],
  settings: IndicatorSettings,
  nowMs: number = Date.now(),
): CompositeResult | null {
  const cfg = settings.composite;
  if (!cfg?.enabled || klines.length === 0) return null;

  const members = compositeMembers(cfg, hasRealVolume(klines));
  const horizon = Math.max(1, Math.min(200, Math.round(cfg.horizon || 10)));
  const buyLevel = clampLevel(cfg.buyLevel, 50);
  const strongLevel = clampLevel(cfg.strongLevel, 80);

  const n = klines.length;
  const score: (number | null)[] = new Array(n).fill(null);
  const cls: CompositeClass[] = new Array(n).fill(0);
  const events: CompositeEvent[] = [];
  const stats = emptyStats(horizon);

  if (members.length === 0) {
    return { members, score, cls, events, current: null, stats };
  }

  const dirs = new Map<string, SignalDir[]>();
  for (const key of members) {
    const built = buildDirs(key, klines, settings);
    if (built) dirs.set(key, latchDirs(built));
  }
  const keys = [...dirs.keys()];
  if (keys.length === 0) return { members, score, cls, events, current: null, stats };

  // Son bağlanmış şam — formalaşan şam heç vaxt qiymətləndirilmir
  let lastClosed = n - 1;
  while (lastClosed >= 0 && klines[lastClosed].closeTime > nowMs) lastClosed--;

  let warmed = false;
  for (let i = 0; i <= lastClosed; i++) {
    let sum = 0;
    let any = false;
    for (const k of keys) {
      const d = dirs.get(k)![i];
      sum += d;
      if (d !== 0) any = true;
    }
    // Heç bir indikator hələ istiqamət verməyibsə — warm-up
    if (!warmed && !any) continue;
    warmed = true;
    const sc = Math.round((sum / keys.length) * 100);
    score[i] = sc;
    cls[i] = classify(sc, buyLevel, strongLevel);
  }

  for (let i = 0; i <= lastClosed; i++) {
    const c = cls[i];
    if (c === 0 || score[i] === null) continue;
    const prev: CompositeClass = i > 0 ? cls[i - 1] : 0;
    const fresh = prev === 0 || Math.sign(prev) !== Math.sign(c) || Math.abs(c) > Math.abs(prev);
    if (!fresh) continue;
    events.push({
      index: i,
      time: Math.floor(klines[i].openTime / 1000) as UTCTimestamp,
      cls: c as Exclude<CompositeClass, 0>,
      score: score[i]!,
      price: klines[i].close,
    });
  }

  // ── Keçmiş performans ──
  const firstScored = score.findIndex(v => v !== null);
  if (lastClosed >= 0) {
    stats.bars = firstScored >= 0 ? lastClosed - firstScored + 1 : 0;
    stats.from = firstScored >= 0 ? Math.floor(klines[firstScored].openTime / 1000) as UTCTimestamp : null;
    stats.to = Math.floor(klines[lastClosed].openTime / 1000) as UTCTimestamp;
  }

  const sums: Record<number, { hits: number; move: number }> = {};
  for (const ev of events) {
    const s = stats.byClass[ev.cls];
    s.count++;
    const j = ev.index + horizon;
    if (j > lastClosed) continue;
    const dir = ev.cls > 0 ? 1 : -1;
    const move = dir * (klines[j].close - ev.price) / ev.price * 100;
    s.measured++;
    const acc = (sums[ev.cls] ??= { hits: 0, move: 0 });
    if (move > 0) acc.hits++;
    acc.move += move;
  }
  for (const c of COMPOSITE_CLASSES) {
    const s = stats.byClass[c];
    if (s.measured > 0) {
      s.hitRate = (sums[c].hits / s.measured) * 100;
      s.avgMovePct = sums[c].move / s.measured;
    }
  }

  const lastClose = lastClosed >= 0 ? klines[lastClosed].close : null;
  stats.flip = simulate(events, lastClose, () => true);
  stats.strongOnly = simulate(events, lastClose, ev => Math.abs(ev.cls) === 2);

  let current: CompositeResult['current'] = null;
  if (lastClosed >= 0 && score[lastClosed] !== null) {
    const votes: Record<string, SignalDir> = {};
    for (const k of keys) votes[k] = dirs.get(k)![lastClosed];
    current = { score: score[lastClosed]!, cls: cls[lastClosed], votes };
  }

  return { members: keys, score, cls, events, current, stats };
}

/** Qrafikdə göstərilən növlər — config-in `show` sahəsi ilə eyni açarlar */
export const COMPOSITE_SHOW_KEY: Record<Exclude<CompositeClass, 0>, keyof CompositeConfig['show']> = {
  2: 'strongBuy',
  1: 'buy',
  [-1]: 'sell',
  [-2]: 'strongSell',
};

/**
 * Qrafik markerləri. Yazı (labels) sönülüdürsə yalnız rəngli ox qoyulur —
 * STRONG siqnal daha böyük ox və tünd rənglə fərqlənir.
 * `show` yalnız qrafikdəki görünüşü süzür; test statistikası hamısını sayır.
 */
export function compositeMarkers(
  result: CompositeResult | null,
  cfg?: Pick<CompositeConfig, 'labels' | 'show'>,
): SeriesMarker<UTCTimestamp>[] {
  if (!result) return [];
  const labels = cfg?.labels ?? false;
  return result.events
    .filter(ev => cfg?.show?.[COMPOSITE_SHOW_KEY[ev.cls]] ?? true)
    .map(ev => {
      const buy = ev.cls > 0;
      const strong = Math.abs(ev.cls) === 2;
      return {
        time: ev.time,
        position: buy ? 'belowBar' : 'aboveBar',
        color: COMPOSITE_COLOR[ev.cls],
        shape: buy ? 'arrowUp' : 'arrowDown',
        text: labels ? COMPOSITE_LABEL[ev.cls] : '',
        size: strong ? 1.6 : 1,
      } satisfies SeriesMarker<UTCTimestamp>;
    });
}

/** Panel histoqramı üçün data — yalnız hesablanmış (bağlanmış) şamlar */
export function compositeHistogram(
  klines: Kline[],
  result: CompositeResult | null,
): { time: UTCTimestamp; value: number; color: string }[] {
  if (!result) return [];
  const out: { time: UTCTimestamp; value: number; color: string }[] = [];
  for (let i = 0; i < klines.length; i++) {
    const v = result.score[i];
    if (v === null) continue;
    const c = result.cls[i];
    out.push({
      time: Math.floor(klines[i].openTime / 1000) as UTCTimestamp,
      value: v,
      color: c === 0 ? 'rgba(136,136,136,0.45)' : COMPOSITE_COLOR[c],
    });
  }
  return out;
}
