import type { Kline } from '../services/binanceApi';

/** Cədvəl keşində bir TF üçün saxlanılan maksimum şam sayı (chart 3000 göndərə bilər) */
const MAX_KEEP = 3000;

export const TF_DURATION_MS: Record<string, number> = {
  '1m': 60_000, '3m': 180_000, '5m': 300_000, '15m': 900_000, '30m': 1_800_000,
  '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000, '1w': 604_800_000,
};

export interface MergeResult {
  data: Kline[];
  /** Yeni hissə ilə köhnə seriya arasında boşluq var — tam yükləmə lazımdır */
  gap: boolean;
}

/**
 * Serverdən gələn hissəni (tail) mövcud seriyaya birləşdirir. Gələn seriya
 * mövcud olanın əvvəlindən başlayırsa (tam yükləmə) sadəcə onu əvəz edir.
 * Üst-üstə düşən şamlarda yeni dəyər qalib gəlir — keşə açıq halda düşmüş
 * sonuncu şam beləcə bağlanmış versiyası ilə düzəlir.
 */
export function mergeKlines(existing: Kline[] | undefined, incoming: Kline[]): MergeResult {
  if (!incoming.length) return { data: existing ?? [], gap: false };
  if (!existing?.length || incoming[0].openTime <= existing[0].openTime) {
    return { data: incoming, gap: false };
  }
  const first = incoming[0].openTime;
  // Yalnız ÜST-ÜSTƏ düşəndə birləşdir: gələn hissə mövcud sonuncu şamı da
  // ehtiva edirsə arada itmiş şam ola bilməz (bazar fasilələri də daxil).
  // Əks halda boşluq var — çağıran tam seriya istəməlidir.
  if (first > existing[existing.length - 1].openTime) return { data: existing, gap: true };

  let cut = existing.length;
  while (cut > 0 && existing[cut - 1].openTime >= first) cut--;
  const merged = existing.slice(0, cut).concat(incoming);
  return { data: merged.length > MAX_KEEP ? merged.slice(-MAX_KEEP) : merged, gap: false };
}

/**
 * Yalnız bağlanmış şamlar. Siqnal məntiqi açıq şamda işləsə, şam bağlanana
 * qədər siqnal yaranıb-itə bilər (repaint). Sonuncu şam açıqdırsa atılır;
 * dəyişiklik yoxdursa eyni obyekt qaytarılır (memo-lar qırılmasın).
 */
/**
 * Kəsilmiş massiv mənbə massivə görə yadda saxlanır: eyni mənbə üçün həmişə
 * EYNİ obyekt qaytarılır, ona görə ondan asılı memo-lar (engine skanı) işləyir.
 * Keş massivləri dəyişdirilmir (birləşdirmə həmişə yeni massiv yaradır).
 */
const closedSliceMemo = new WeakMap<Kline[], Kline[]>();

export function closedKlineMap(
  map: Record<string, Kline[]>,
  now = Date.now(),
): Record<string, Kline[]> {
  let out: Record<string, Kline[]> | null = null;
  for (const tf in map) {
    const arr = map[tf];
    if (arr?.length && arr[arr.length - 1].closeTime > now) {
      if (!out) out = { ...map };
      let sliced = closedSliceMemo.get(arr);
      if (!sliced) {
        sliced = arr.slice(0, -1);
        closedSliceMemo.set(arr, sliced);
      }
      out[tf] = sliced;
    }
  }
  return out ?? map;
}
