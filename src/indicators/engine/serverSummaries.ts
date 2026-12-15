/**
 * Cədvəlin Engine sütunu üçün server xülasələri (yalnız kripto).
 *
 * Server eyni summaryFromResult-u eyni mühərriklə yalnız təsdiqlənmiş şamlar
 * üzərində hesablayır; burada həmin nəticələr keşlənir. Server əlçatmazdırsa,
 * mühərrik imzası fərqlidirsə və ya xülasə köhnəlibsə — null qaytarılır və
 * cədvəl brauzer hesablamasından (summarizeEngine) istifadə edir.
 */
import { getEngineSettings } from './store';
import { isEngineTf, TF_MS } from './mtf';
import type { EngineSummary } from './summary';
import { calcSettingsParam, CLIENT_ENGINE_HASH, fetchServerSummaries, SUMMARY_BATCH } from '../../services/engineApi';

interface Entry {
  summary: EngineSummary | null;
  settingsKey: string;
  at: number;
}

const cache = new Map<string, Entry>();
let hashMismatch = false;
let running: AbortController | null = null;

function keyOf(base: string, tf: string): string {
  return `${base.toUpperCase()}|${tf}`;
}

/** Köhnəlmə həddi: bir şam + 1 dəq (4h/1d üçün ən çox 5 dəq + 1 dəq) */
function maxAge(tf: string): number {
  return Math.min(isEngineTf(tf) ? TF_MS[tf] : 60_000, 5 * 60_000) + 60_000;
}

/**
 * Cədvəl sətri üçün server xülasəsi; undefined = server nəticəsi yoxdur (brauzer hesablasın).
 * `null` server cavabıdır (kifayət qədər şam yoxdur) — brauzer də eyni nəticəyə gəlir.
 */
export function getServerSummary(base: string, tf: string): EngineSummary | null | undefined {
  if (hashMismatch) return undefined;
  const e = cache.get(keyOf(base, tf));
  if (!e) return undefined;
  if (Date.now() - e.at > maxAge(tf)) return undefined;
  if (e.settingsKey !== calcSettingsParam(getEngineSettings())) return undefined;
  return e.summary;
}

/**
 * Verilən kripto bazaları (BTC, ETH…) üçün serverdən yenilə. Yeni çağırış
 * köhnəni ləğv edir. Nəticə: yenilənmiş sətir sayı (0 = heç nə dəyişmədi).
 */
export async function refreshServerSummaries(bases: string[], tf: string): Promise<number> {
  if (!isEngineTf(tf) || bases.length === 0 || hashMismatch) return 0;
  running?.abort();
  const ac = new AbortController();
  running = ac;
  const settings = getEngineSettings();
  const settingsKey = calcSettingsParam(settings);
  const uniq = [...new Set(bases.map(b => b.toUpperCase()))];
  let updated = 0;
  for (let i = 0; i < uniq.length; i += SUMMARY_BATCH) {
    if (ac.signal.aborted) break;
    const chunk = uniq.slice(i, i + SUMMARY_BATCH);
    try {
      const res = await fetchServerSummaries(chunk.map(b => `${b}USDT`), tf, settings, ac.signal);
      if (res.engineHash !== CLIENT_ENGINE_HASH) {
        // Server başqa mühərrik versiyasındadır — bütün sessiya brauzerdə hesablansın
        hashMismatch = true;
        cache.clear();
        return 0;
      }
      const at = Date.now();
      for (const it of res.items) {
        if (it.error) continue; // data yoxdur → brauzer
        const base = it.symbol.replace(/USDT$/, '');
        cache.set(keyOf(base, tf), { summary: it.summary, settingsKey, at });
        updated++;
      }
    } catch {
      // Şəbəkə/limit xətası — bu dövrəni dayandır, brauzer hesablaması davam edir
      break;
    }
  }
  if (running === ac) running = null;
  return updated;
}

export function serverSummaryStats(): { entries: number; disabled: boolean } {
  return { entries: cache.size, disabled: hashMismatch };
}
