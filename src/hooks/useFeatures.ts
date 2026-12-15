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
    setLoading(true);
    fetchFeatures()
      .then(f => { if (!cancelled) setFeatures(f); })
      .catch(() => { if (!cancelled) setFeatures([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [userId]);

  return { has: (f: string) => features.includes(f), loading };
}
