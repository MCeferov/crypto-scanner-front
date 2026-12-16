import type { SeriesMarker, UTCTimestamp } from 'lightweight-charts';
import type { Kline } from '../services/binanceApi';
import type { CompositeConfig, IndicatorSettings } from '../types/chart';
import { isNum } from './library/math';
import { computeSeries, DEFAULT_PARAMS, type Series } from './engine/series';
import { computeStructure } from './engine/structure';

/**
 * "Siqnal Cəmi" — sabit tərkibli, qrup-əsaslı kompozit indikator.
 *
 * İstifadəçi indikator SEÇMİR. Master Prompt-dakı indikatorlar mühərrikin öz
 * hesablamaları (computeSeries — eyni parametrlər) ilə qruplara bölünür:
 *
 *   TREND    (4): EMA 3/5 · Supertrend · ADX/DMI · Keltner Channel (20, 2)
 *   MOMENTUM (6): RSI · Stoch RSI (8,10,3,3) · CCI (25) · MACD · TRIX · TSI
 *   HƏCM     (3): OBV · Həcm təzyiqi · Relative Volume
 *   + Struktur (HH/HL, LH/LL) və ADX gücü — yalnız STRONG üçün
 *
 * Qrup "razıdır" = qrupdakı indikatorların ən azı 2/3-si EYNİ ANDA eyni
 * istiqaməti göstərir (trend 3/4, momentum 4/6, həcm 2/3).
 *
 *   BUY          = Trend razı AL + Momentum razı AL + Həcm SAT deyil
 *   STRONG BUY   = BUY + trend 4/4 + momentum ≥ 5/6 + həcm AL
 *                  + ADX ≥ 20 + struktur LH/LL deyil
 *   SELL / STRONG SELL — tam tərsi.
 *
 * GECİKMƏNİN AZALDILMASI (prompt §2, Early Momentum Detection):
 * hər indikatorun işarəsini təyin edən fərq (məs. MACD histoqramı, EMA3−EMA5,
 * DI+ − DI−) son 2 şam ardıcıl kiçilibsə və son 5 şamdakı zirvəsinin yarısından
 * aşağı düşübsə, indikator "dönür" sayılır və səsini YENİ istiqamətə verir.
 * Beləliklə geri qalan indikator kəsişməni 2–3 şam gözləmədən qrupun
 * razılığına qoşulur. Qazanılan şam sayı "Gecikmə" statistikasında ölçülür.
 *
 * Yalnız BAĞLANMIŞ şamlar; hər hesab i və əvvəlki şamlardan — repaint yoxdur.
 * Qərar mühərrikinə toxunmur — onun hesablama modullarını yalnız oxuyur.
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
  // SELL çəhrayı — tünd qırmızı STRONG SELL və mühərrikin qırmızı CS markeri ilə qarışmasın
  [-1]: '#ec407a',
  [-2]: '#d50000',
};

export type GroupKey = 'trend' | 'momentum' | 'volume';

export const GROUP_LABEL: Record<GroupKey, string> = {
  trend: 'Trend',
  momentum: 'Momentum',
  volume: 'Həcm',
};

/** STRONG üçün minimum ADX */
export const STRONG_ADX = 20;

/** Bir indikatorun bir şamdakı səsi */
export interface Vote {
  /** 1 = AL, −1 = SAT, 0 = neytral (dönür və ya məlumat yoxdur) */
  vote: 1 | 0 | -1;
  /** İşarəyə görə istiqamət (dönmə nəzərə alınmadan) */
  raw: 1 | 0 | -1;
  /** Erkən dönmə: köhnə istiqamət sönür, səs yeni istiqamətə verilib */
  turning: boolean;
}

export interface GroupState {
  key: GroupKey;
  total: number;
  bull: number;
  bear: number;
  /** 1 = qrup AL-da razıdır, −1 = SAT-da, 0 = razılıq yoxdur */
  dir: 1 | 0 | -1;
  /** −1 … +1 */
  score: number;
  members: { id: string; label: string; v: Vote }[];
}

export interface BarState {
  groups: Record<GroupKey, GroupState | null>;
  adx: number;
  structure: 1 | 0 | -1;
  structureLabel: string;
  score: number;
  cls: CompositeClass;
}

export interface CompositeEvent {
  index: number;
  time: UTCTimestamp;
  cls: Exclude<CompositeClass, 0>;
  score: number;
  price: number;
}

export interface ClassStats {
  count: number;
  measured: number;
  hitRate: number | null;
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
  open: { dir: 1 | -1; entry: number; pnlPct: number; since: UTCTimestamp } | null;
}

export interface LatencyStats {
  /** Erkən dönmə ilə siqnal, onsuz eyni siqnaldan orta neçə şam tez gəlir */
  avgBarsEarlier: number | null;
  /** Müqayisə olunan siqnal sayı */
  matched: number;
  /** Trend qrupunda ilk və son indikatorun eyni istiqamətə keçməsi arasındakı orta fərq (şam) */
  trendSpread: number | null;
  momentumSpread: number | null;
}

export interface CompositeStats {
  bars: number;
  from: UTCTimestamp | null;
  to: UTCTimestamp | null;
  horizon: number;
  byClass: Record<Exclude<CompositeClass, 0>, ClassStats>;
  flip: TradeStats;
  strongOnly: TradeStats;
  latency: LatencyStats;
}

export interface CompositeResult {
  hasVolume: boolean;
  score: (number | null)[];
  cls: CompositeClass[];
  events: CompositeEvent[];
  current: BarState | null;
  stats: CompositeStats;
}

// ─────────────────────────────────────────────────────────────────────────────
// İndikator fərqləri — işarə = istiqamət
// ─────────────────────────────────────────────────────────────────────────────

interface MemberDef {
  id: string;
  label: string;
  group: GroupKey;
  /** İşarəsi istiqaməti verən fərq; NaN = məlumat yoxdur */
  spread: (s: Series, i: number) => number;
  /** Dönmə qaydası tətbiq olunurmu (həcm təsdiqi kimi anlıq ölçülərdə yox) */
  early: boolean;
}

function diff(a: number[], b: number[], i: number): number {
  return isNum(a[i]) && isNum(b[i]) ? a[i] - b[i] : NaN;
}

/** Son 5 şamın həcm təzyiqi: (alış şamlarının həcmi − satış şamlarının həcmi) / cəmi */
function volumePressure(s: Series, i: number): number {
  if (i < 4) return NaN;
  let signed = 0;
  let total = 0;
  for (let k = i - 4; k <= i; k++) {
    const v = s.volume[k];
    total += v;
    signed += s.close[k] > s.open[k] ? v : s.close[k] < s.open[k] ? -v : 0;
  }
  return total > 0 ? signed / total : NaN;
}

const MEMBERS: MemberDef[] = [
  // ── Trend ──
  { id: 'ema35', label: 'EMA 3/5', group: 'trend', early: true, spread: (s, i) => diff(s.emaFast, s.emaSlow, i) },
  {
    id: 'st', label: 'Supertrend', group: 'trend', early: true,
    // Uptrend-də xətt qiymətin altındadır → close − line müsbət; downtrend-də mənfi
    spread: (s, i) => (s.stDir[i] === 0 || !isNum(s.stLine[i]) ? NaN : s.close[i] - s.stLine[i]),
  },
  { id: 'dmi', label: 'ADX/DMI', group: 'trend', early: true, spread: (s, i) => diff(s.diPlus, s.diMinus, i) },
  { id: 'kc', label: 'Keltner', group: 'trend', early: true, spread: (s, i) => (isNum(s.kcMid[i]) ? s.close[i] - s.kcMid[i] : NaN) },
  // ── Momentum ──
  { id: 'rsi', label: 'RSI', group: 'momentum', early: true, spread: (s, i) => (isNum(s.rsi[i]) ? s.rsi[i] - 50 : NaN) },
  { id: 'stoch', label: 'Stoch RSI', group: 'momentum', early: true, spread: (s, i) => diff(s.stochK, s.stochD, i) },
  { id: 'cci', label: 'CCI', group: 'momentum', early: true, spread: (s, i) => (isNum(s.cci[i]) ? s.cci[i] : NaN) },
  { id: 'macd', label: 'MACD', group: 'momentum', early: true, spread: (s, i) => (isNum(s.macdHist[i]) ? s.macdHist[i] : NaN) },
  { id: 'trix', label: 'TRIX', group: 'momentum', early: true, spread: (s, i) => diff(s.trix, s.trixSignal, i) },
  { id: 'tsi', label: 'TSI', group: 'momentum', early: true, spread: (s, i) => diff(s.tsi, s.tsiSignal, i) },
  // ── Həcm ──
  { id: 'obv', label: 'OBV', group: 'volume', early: true, spread: (s, i) => diff(s.obv, s.obvEma, i) },
  { id: 'vpress', label: 'Həcm təzyiqi', group: 'volume', early: true, spread: volumePressure },
  {
    id: 'rvol', label: 'Relative Volume', group: 'volume', early: false,
    // Orta həcmdən yuxarı şam öz istiqamətini təsdiqləyir; aşağı həcm — neytral
    spread: (s, i) => (isNum(s.rvol[i]) && s.rvol[i] >= 1 ? s.close[i] - s.open[i] : 0),
  },
];

const GROUP_KEYS: GroupKey[] = ['trend', 'momentum', 'volume'];

/** Qrup razılığı üçün lazım olan say: ceil(2/3 × ölçü) → 4→3, 6→4, 3→2 */
function need(total: number): number {
  return Math.ceil((total * 2) / 3);
}

function sign(x: number): 1 | 0 | -1 {
  return x > 0 ? 1 : x < 0 ? -1 : 0;
}

/**
 * Erkən dönmə: fərq 2 şam ardıcıl sıfıra doğru kiçilir və son 5 şamdakı
 * ən böyük qiymətinin yarısından aşağıdır. Yalnız keçmiş məlumatla.
 */
function isTurning(x: number[], i: number): boolean {
  if (i < 5) return false;
  const v0 = x[i], v1 = x[i - 1], v2 = x[i - 2];
  if (!Number.isFinite(v0) || !Number.isFinite(v1) || !Number.isFinite(v2)) return false;
  const sg = sign(v0);
  if (sg === 0 || sign(v1) !== sg || sign(v2) !== sg) return false;
  const a0 = Math.abs(v0), a1 = Math.abs(v1), a2 = Math.abs(v2);
  if (!(a0 < a1 && a1 < a2)) return false;
  let peak = 0;
  for (let k = i - 5; k <= i; k++) {
    if (Number.isFinite(x[k]) && sign(x[k]) === sg) peak = Math.max(peak, Math.abs(x[k]));
  }
  return a0 < 0.5 * peak;
}

interface Core {
  n: number;
  s: Series;
  spreads: number[][];
  structure: (1 | 0 | -1)[];
  structureLabel: string[];
  firstValid: number;
  members: MemberDef[];
}

function buildCore(klines: Kline[]): Core {
  const s = computeSeries(klines, DEFAULT_PARAMS);
  const st = computeStructure(s, DEFAULT_PARAMS.pivotLeft, DEFAULT_PARAMS.pivotRight);
  const members = MEMBERS.filter(m => m.group !== 'volume' || s.hasVolume);
  const spreads = members.map(m => {
    const out = new Array<number>(s.n);
    for (let i = 0; i < s.n; i++) out[i] = m.spread(s, i);
    return out;
  });
  const structure = st.structure.map(l => (l === 'HH/HL' ? 1 : l === 'LH/LL' ? -1 : 0) as 1 | 0 | -1);

  // Trend və momentum indikatorlarının hamısı hesablana bildiyi ilk şam
  const core = members.map((m, j) => ({ m, j })).filter(x => x.m.group !== 'volume');
  let firstValid = s.n;
  for (let i = 0; i < s.n; i++) {
    if (core.every(({ j }) => Number.isFinite(spreads[j][i])) && isNum(s.adx[i])) { firstValid = i; break; }
  }
  return { n: s.n, s, spreads, structure, structureLabel: st.structure, firstValid, members };
}

function evalBar(c: Core, i: number, early: boolean): BarState {
  const groups: Record<GroupKey, GroupState | null> = { trend: null, momentum: null, volume: null };
  for (const g of GROUP_KEYS) {
    const idx = c.members.map((m, j) => ({ m, j })).filter(x => x.m.group === g);
    if (idx.length === 0) continue;
    let bull = 0, bear = 0;
    const members = idx.map(({ m, j }) => {
      const x = c.spreads[j][i];
      const raw = Number.isFinite(x) ? sign(x) : 0;
      const turning = early && m.early && raw !== 0 && isTurning(c.spreads[j], i);
      const vote = (turning ? -raw : raw) as 1 | 0 | -1;
      if (vote === 1) bull++;
      else if (vote === -1) bear++;
      return { id: m.id, label: m.label, v: { vote, raw, turning } };
    });
    const total = idx.length;
    const k = need(total);
    const dir: 1 | 0 | -1 = bull >= k ? 1 : bear >= k ? -1 : 0;
    groups[g] = { key: g, total, bull, bear, dir, score: (bull - bear) / total, members };
  }

  const adx = isNum(c.s.adx[i]) ? c.s.adx[i] : 0;
  const structure = c.structure[i] ?? 0;
  const T = groups.trend!;
  const M = groups.momentum!;
  const V = groups.volume;

  let cls: CompositeClass = 0;
  for (const d of [1, -1] as const) {
    if (T.dir !== d || M.dir !== d) continue;
    if (V && V.dir === -d) continue;
    const tAll = d === 1 ? T.bull === T.total : T.bear === T.total;
    const mCount = d === 1 ? M.bull : M.bear;
    const vOk = !V || V.dir === d;
    const strong = tAll && mCount >= M.total - 1 && vOk && adx >= STRONG_ADX && structure !== -d;
    cls = (strong ? 2 * d : d) as CompositeClass;
  }

  // Skor (−100 … +100): trend 40, momentum 35, həcm 25 (həcm yoxdursa yenidən bölünür)
  const parts: [number, number][] = [[T.score, 40], [M.score, 35]];
  if (V) parts.push([V.score, 25]);
  const wsum = parts.reduce((a, [, w]) => a + w, 0);
  const score = Math.round((parts.reduce((a, [v, w]) => a + v * w, 0) / wsum) * 100);

  return { groups, adx, structure, structureLabel: c.structureLabel[i] ?? '—', score, cls };
}

function lastClosedIndex(klines: Kline[], nowMs: number): number {
  let i = klines.length - 1;
  while (i >= 0 && klines[i].closeTime > nowMs) i--;
  return i;
}

function classSeries(c: Core, lastClosed: number, early: boolean): { cls: CompositeClass[]; score: (number | null)[] } {
  const cls: CompositeClass[] = new Array(c.n).fill(0);
  const score: (number | null)[] = new Array(c.n).fill(null);
  for (let i = c.firstValid; i <= lastClosed; i++) {
    const b = evalBar(c, i, early);
    cls[i] = b.cls;
    score[i] = b.score;
  }
  return { cls, score };
}

/** Neçə ardıcıl neytral şamdan sonra eyni istiqamətdə yeni siqnala icazə var */
export const COOLDOWN_BARS = 5;

/**
 * Təkrar siqnal qoruması (prompt §7: Duplicate Signal Protection + Cooldown):
 *   - istiqamət dəyişəndə (AL → SAT) yeni siqnal;
 *   - eyni istiqamətdə BUY-dan sonra STRONG BUY yalnız BİR dəfə (gücləndi);
 *   - eyni istiqamətdə təkrar siqnal yalnız ≥ COOLDOWN_BARS neytral şamdan sonra.
 * BUY ↔ STRONG BUY və BUY → neytral → BUY titrəməsi marker yaratmır.
 */
function eventsOf(cls: CompositeClass[], score: (number | null)[], klines: Kline[], from: number, to: number): CompositeEvent[] {
  const events: CompositeEvent[] = [];
  let runDir = 0;
  let strongDone = false;
  let neutral = 0;
  for (let i = Math.max(from, 0); i <= to; i++) {
    const c = cls[i];
    if (c === 0) {
      neutral++;
      if (neutral >= COOLDOWN_BARS) { runDir = 0; strongDone = false; }
      continue;
    }
    neutral = 0;
    const d = Math.sign(c);
    const strong = Math.abs(c) === 2;
    let fire = false;
    if (d !== runDir) {
      fire = true;
      runDir = d;
      strongDone = strong;
    } else if (strong && !strongDone) {
      fire = true;
      strongDone = true;
    }
    if (!fire) continue;
    events.push({
      index: i,
      time: Math.floor(klines[i].openTime / 1000) as UTCTimestamp,
      cls: c as Exclude<CompositeClass, 0>,
      score: score[i] ?? 0,
      price: klines[i].close,
    });
  }
  return events;
}

// ─────────────────────────────────────────────────────────────────────────────
// Keçmiş test
// ─────────────────────────────────────────────────────────────────────────────

function emptyTrades(): TradeStats {
  return {
    trades: 0, wins: 0, winRate: null, avgPct: null, totalPct: 0,
    profitFactor: null, bestPct: null, worstPct: null, open: null,
  };
}

function simulate(events: CompositeEvent[], lastClose: number | null, enter: (ev: CompositeEvent) => boolean): TradeStats {
  const out = emptyTrades();
  const results: number[] = [];
  let pos: { dir: 1 | -1; entry: number; since: UTCTimestamp } | null = null;
  for (const ev of events) {
    const dir: 1 | -1 = ev.cls > 0 ? 1 : -1;
    if (pos && pos.dir !== dir) {
      results.push((pos.dir * (ev.price - pos.entry)) / pos.entry * 100);
      pos = null;
    }
    if (!pos && enter(ev)) pos = { dir, entry: ev.price, since: ev.time };
  }
  out.trades = results.length;
  if (results.length) {
    const gains = results.filter(r => r > 0);
    const grossWin = gains.reduce((a, b) => a + b, 0);
    const grossLoss = -results.filter(r => r <= 0).reduce((a, b) => a + b, 0);
    out.wins = gains.length;
    out.winRate = (gains.length / results.length) * 100;
    out.totalPct = results.reduce((a, b) => a + b, 0);
    out.avgPct = out.totalPct / results.length;
    out.profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : null;
    out.bestPct = Math.max(...results);
    out.worstPct = Math.min(...results);
  }
  if (pos && lastClose !== null) {
    out.open = { ...pos, pnlPct: (pos.dir * (lastClose - pos.entry)) / pos.entry * 100 };
  }
  return out;
}

const SPREAD_LOOKBACK = 20;

/**
 * Qrup daxilində gecikmə: qrup razılığa çatdığı hər yeni hadisədə, həmin
 * istiqamətə ən erkən və ən gec keçən indikator arasındakı şam fərqi.
 */
function groupSpread(c: Core, events: CompositeEvent[], g: GroupKey): number | null {
  const idx = c.members.map((m, j) => ({ m, j })).filter(x => x.m.group === g).map(x => x.j);
  const spreads: number[] = [];
  for (const ev of events.filter((e, k) => k === 0 || Math.sign(events[k - 1].cls) !== Math.sign(e.cls))) {
    const d = ev.cls > 0 ? 1 : -1;
    const flips: number[] = [];
    for (const j of idx) {
      const x = c.spreads[j];
      if (sign(x[ev.index]) !== d) continue;
      let k = ev.index;
      while (k > c.firstValid && sign(x[k - 1]) === d && ev.index - k < SPREAD_LOOKBACK) k--;
      // Pəncərədən əvvəl də eyni istiqamətdə idisə — bu dönüşdə iştirak etməyib
      if (ev.index - k >= SPREAD_LOOKBACK) continue;
      flips.push(k);
    }
    if (flips.length >= 2) spreads.push(Math.max(...flips) - Math.min(...flips));
  }
  return spreads.length ? spreads.reduce((a, b) => a + b, 0) / spreads.length : null;
}

// ─────────────────────────────────────────────────────────────────────────────

export function computeComposite(
  klines: Kline[],
  settings: IndicatorSettings,
  nowMs: number = Date.now(),
  /** Yalnız test üçün: erkən dönmə qaydasını söndür */
  early = true,
): CompositeResult | null {
  const cfg = settings.composite;
  if (!cfg?.enabled || klines.length === 0) return null;

  const horizon = Math.max(1, Math.min(200, Math.round(cfg.horizon || 10)));
  const c = buildCore(klines);
  const lastClosed = lastClosedIndex(klines, nowMs);

  const { cls, score } = classSeries(c, lastClosed, early);
  const events = eventsOf(cls, score, klines, c.firstValid, lastClosed);

  const cBy = (): ClassStats => ({ count: 0, measured: 0, hitRate: null, avgMovePct: null });
  const stats: CompositeStats = {
    bars: 0, from: null, to: null, horizon,
    byClass: { 2: cBy(), 1: cBy(), [-1]: cBy(), [-2]: cBy() } as CompositeStats['byClass'],
    flip: emptyTrades(),
    strongOnly: emptyTrades(),
    latency: { avgBarsEarlier: null, matched: 0, trendSpread: null, momentumSpread: null },
  };

  if (lastClosed >= c.firstValid) {
    stats.bars = lastClosed - c.firstValid + 1;
    stats.from = Math.floor(klines[c.firstValid].openTime / 1000) as UTCTimestamp;
    stats.to = Math.floor(klines[lastClosed].openTime / 1000) as UTCTimestamp;
  }

  const sums: Record<number, { hits: number; move: number }> = {};
  for (const ev of events) {
    const s = stats.byClass[ev.cls];
    s.count++;
    const j = ev.index + horizon;
    if (j > lastClosed) continue;
    const dir = ev.cls > 0 ? 1 : -1;
    const move = (dir * (klines[j].close - ev.price)) / ev.price * 100;
    s.measured++;
    const acc = (sums[ev.cls] ??= { hits: 0, move: 0 });
    if (move > 0) acc.hits++;
    acc.move += move;
  }
  for (const k of COMPOSITE_CLASSES) {
    const s = stats.byClass[k];
    if (s.measured > 0) {
      s.hitRate = (sums[k].hits / s.measured) * 100;
      s.avgMovePct = sums[k].move / s.measured;
    }
  }

  const lastClose = lastClosed >= 0 ? klines[lastClosed].close : null;
  stats.flip = simulate(events, lastClose, () => true);
  stats.strongOnly = simulate(events, lastClose, ev => Math.abs(ev.cls) === 2);

  // Erkən dönmə ilə / onsuz: eyni istiqamətli ilk BUY/SELL siqnalları müqayisəsi
  const plain = classSeries(c, lastClosed, false);
  const turns = (evs: CompositeEvent[]) =>
    evs.filter((e, k) => k === 0 || Math.sign(evs[k - 1].cls) !== Math.sign(e.cls));
  const plainTurns = turns(eventsOf(plain.cls, plain.score, klines, c.firstValid, lastClosed));
  const diffs: number[] = [];
  for (const ev of turns(events)) {
    const d = Math.sign(ev.cls);
    // Ən yaxın eyni istiqamətli "erkən dönməsiz" siqnal (±10 şam)
    let best: CompositeEvent | null = null;
    for (const p of plainTurns) {
      if (Math.sign(p.cls) !== d || Math.abs(p.index - ev.index) > 10) continue;
      if (!best || Math.abs(p.index - ev.index) < Math.abs(best.index - ev.index)) best = p;
    }
    if (best) diffs.push(best.index - ev.index);
  }
  stats.latency.matched = diffs.length;
  stats.latency.avgBarsEarlier = diffs.length ? diffs.reduce((a, b) => a + b, 0) / diffs.length : null;
  stats.latency.trendSpread = groupSpread(c, events, 'trend');
  stats.latency.momentumSpread = groupSpread(c, events, 'momentum');

  const current = lastClosed >= c.firstValid ? evalBar(c, lastClosed, early) : null;

  return { hasVolume: c.s.hasVolume, score, cls, events, current, stats };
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
