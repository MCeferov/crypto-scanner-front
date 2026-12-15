import React, { useCallback, useRef, useState } from 'react';
import type { CoinData } from '../../context/MarketContext';
import type { AIAnalysisResult } from '../../services/aiAnalysis';
import type { Kline } from '../../services/binanceApi';
import type { LiveKline } from '../../hooks/useEngine';
import { AIAnalysisPanel } from '../CoinDetail/AIAnalysisPanel';
import { Link } from 'wouter';
import { EnginePanel } from './EnginePanel';

/**
 * Qrafikin canlı axınını paneldə istifadə etmək üçün: canlı şam yeniləmələri
 * saniyədə ən çox bir dəfə ötürülür (FAST rejimdə hər tik-də mühərriki
 * yenidən işə salmamaq üçün), şam bağlananda isə dərhal.
 */
export function useChartFeed(syncKlines: (interval: string, klines: Kline[]) => void) {
  const [live, setLive] = useState<LiveKline | null>(null);
  const [chartInterval, setChartInterval] = useState<string | null>(null);
  const lastPush = useRef(0);

  const onKlinesLoaded = useCallback((interval: string, klines: Kline[]) => {
    setChartInterval(interval);
    syncKlines(interval, klines);
  }, [syncKlines]);

  const onLiveKline = useCallback((interval: string, kline: Kline, isClosed: boolean) => {
    const now = Date.now();
    if (!isClosed && now - lastPush.current < 1000) return;
    lastPush.current = now;
    setLive({ interval, kline, isClosed });
  }, []);

  return { live, chartInterval, onKlinesLoaded, onLiveKline };
}

export function DetailSidebar({
  coin, analysis, loading, live, chartInterval,
}: {
  coin: CoinData | null;
  analysis: AIAnalysisResult | null;
  loading: boolean;
  live: LiveKline | null;
  chartInterval: string | null;
}) {
  const [tab, setTab] = useState<'engine' | 'ai'>(() => {
    try { return localStorage.getItem('detail:sidebarTab') === 'ai' ? 'ai' : 'engine'; } catch { return 'engine'; }
  });
  const choose = (t: 'engine' | 'ai') => {
    setTab(t);
    try { localStorage.setItem('detail:sidebarTab', t); } catch { /* ignore */ }
  };

  const tabBtn = (t: 'engine' | 'ai', label: string) => (
    <button
      type="button"
      onClick={() => choose(t)}
      className="flex-1 py-1.5 text-[11px] font-semibold"
      style={{
        color: tab === t ? 'var(--chart-text)' : 'var(--chart-text-dim)',
        borderBottom: `2px solid ${tab === t ? '#f3a52f' : 'transparent'}`,
      }}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex border-b shrink-0" style={{ borderColor: 'var(--chart-border)' }}>
        {tabBtn('engine', 'Qərar mühərriki')}
        {tabBtn('ai', 'AI analiz')}
        <Link href={tab === 'engine' ? '/guide#engine' : '/guide#ai'}>
          <span
            className="px-2.5 py-1.5 text-[11px] font-bold cursor-pointer"
            style={{ color: 'var(--chart-text-dim)' }}
            title="Bu tab necə istifadə olunur — bələdçi"
          >
            ?
          </span>
        </Link>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        {tab === 'engine'
          ? (coin ? <EnginePanel coin={coin} live={live} chartInterval={chartInterval} /> : null)
          : <AIAnalysisPanel analysis={analysis} coin={coin} loading={loading} />}
      </div>
    </div>
  );
}
