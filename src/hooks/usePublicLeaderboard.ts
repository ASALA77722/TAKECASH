import { useEffect, useState } from 'react';
import { apiRequest, type PublicLeaderboardResponse } from '../lib/api';

export function usePublicLeaderboard() {
  const [data, setData] = useState<PublicLeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let timer = 0;
    const refresh = async () => {
      try {
        const next = await apiRequest<PublicLeaderboardResponse>('/leaderboard/public');
        if (!active) return;
        setData(next);
        setError('');
      } catch (requestError) {
        if (!active) return;
        setError(requestError instanceof Error ? requestError.message : 'Classement indisponible.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void refresh();
    if (import.meta.env.VITE_SYNTHETIC_PREVIEW !== 'true') {
      timer = window.setInterval(() => { void refresh(); }, 30_000);
    }
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return { data, loading, error };
}
