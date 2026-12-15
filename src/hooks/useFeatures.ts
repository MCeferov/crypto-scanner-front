import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { fetchFeatures } from '../services/authApi';

/**
 * İstifadəçiyə verilmiş xüsusi icazələr (backend: user_features cədvəli,
 * `pnpm feature grant ...`). Daxil olmayan istifadəçidə həmişə boşdur.
 *
 * Qeyd: hesablama brauzerdə getdiyi üçün bu, UI səviyyəli gizlətmədir — alət
 * icazəsiz istifadəçiyə göstərilmir və hesablanmır.
 */
export function useFeatures(): { has: (f: string) => boolean; loading: boolean } {
  const { user } = useAuth();
  const [features, setFeatures] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId) {
      setFeatures([]);
      return;
    }
    let cancelled = false;
    const load = () => {
      setLoading(true);
      fetchFeatures()
        .then(f => { if (!cancelled) setFeatures(f); })
        // Şəbəkə xətasında əvvəlki siyahı saxlanılır — alət birdən yox olmasın
        .catch(() => { /* keep previous */ })
        .finally(() => { if (!cancelled) setLoading(false); });
    };
    load();
    // Yeni verilən icazə yenidən giriş etmədən görünsün: tab-a qayıdanda yenilə
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { cancelled = true; document.removeEventListener('visibilitychange', onVisible); };
  }, [userId]);

  return { has: (f: string) => features.includes(f), loading };
}
