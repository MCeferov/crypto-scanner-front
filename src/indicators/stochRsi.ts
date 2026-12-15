import { calculateRSI } from './rsi';

export interface StochRSI {
  k: number;
  d: number;
}

export function calculateStochRSI(
  closes: number[],
  rsiPeriod = 14,
  stochPeriod = 14,
  kSmooth = 3,
  dSmooth = 3
): StochRSI[] {
  const rsiValues = calculateRSI(closes, rsiPeriod);
  if (rsiValues.length < stochPeriod) return [];

  const stochValues: number[] = [];
  for (let i = stochPeriod - 1; i < rsiValues.length; i++) {
    const slice = rsiValues.slice(i - stochPeriod + 1, i + 1);
    const minRSI = Math.min(...slice);
    const maxRSI = Math.max(...slice);
    const range = maxRSI - minRSI;
    const stoch = range === 0 ? 50 : ((rsiValues[i] - minRSI) / range) * 100;
    stochValues.push(stoch);
  }

  if (stochValues.length < kSmooth) return [];

  // TradingView Stoch RSI: K = SMA(stoch, kSmooth), D = SMA(K, dSmooth).
  // Əvvəl EMA istifadə olunurdu — dəyərlər TV-dəkindən fərqlənirdi.
  const kValues = smaArr(stochValues, kSmooth);
  if (kValues.length < dSmooth) return [];

  const dValues = smaArr(kValues, dSmooth);
  const offset = kValues.length - dValues.length;

  return dValues.map((d, i) => ({
    k: kValues[i + offset],
    d,
  }));
}

export function getLatestStochRSI(closes: number[]): StochRSI | null {
  const results = calculateStochRSI(closes);
  if (results.length === 0) return null;
  return results[results.length - 1];
}

/** Sadə hərəkətli orta — nəticə (values.length - period + 1) uzunluqdadır */
function smaArr(values: number[], period: number): number[] {
  if (values.length < period) return [];
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out.push(sum / period);
  }
  return out;
}
