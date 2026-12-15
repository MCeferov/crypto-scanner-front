import React, { useMemo, useCallback } from 'react';
import { useRoute, useLocation } from 'wouter';
import { ArrowLeft } from 'lucide-react';
import { useMarket } from '../context/MarketContext';
import { TradingChart } from '../components/Chart/TradingChart';
import { CoinHeader } from '../components/CoinDetail/CoinHeader';
import { DetailSidebar, useChartFeed } from '../components/Engine/DetailSidebar';
import { useEngineSettings } from '../indicators/engine/store';
import { ThemeToggle } from '../components/ThemeToggle';
import { LanguageSwitcher } from '../components/Controls/LanguageSwitcher';
import { analyzeFromCoin } from '../services/aiAnalysis';
import { useT } from '../context/LocaleContext';
import type { Kline } from '../services/binanceApi';

export function CoinDetailPage() {
  const [, params] = useRoute('/coin/:symbol');
  const [, setLocation] = useLocation();
  const { coins, visibleRsiCols, syncAssetKlines } = useMarket();
  const t = useT();

  const symbol = params?.symbol?.toUpperCase() ?? '';
  const initialTimeframe = visibleRsiCols[0] ?? '1m';
  const coin = useMemo(() => coins.find(c => c.symbol === symbol) ?? null, [coins, symbol]);

  const coinId = coin?.id ?? null;
  const syncKlines = useCallback((interval: string, klines: Kline[]) => {
    if (!coinId) return;
    syncAssetKlines(coinId, { [interval]: klines });
  }, [coinId, syncAssetKlines]);
  const feed = useChartFeed(syncKlines);
  const [engineSettings] = useEngineSettings();
  const sideLeft = engineSettings.panelSide === 'left';

  const analysis = useMemo(() => {
    if (!coin || !coin.indicatorsLoaded) return null;
    return analyzeFromCoin(coin, t);
  }, [coin, t]);

  if (!symbol) {
    return (
      <div className="flex items-center justify-center h-screen" style={{ color: 'var(--chart-text)' }}>
        {t('detail.notFound')}
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col overflow-hidden" style={{ background: 'var(--chart-bg)' }}>
      <div
        className="flex items-center justify-between gap-3 px-4 py-2 border-b"
        style={{ borderColor: 'var(--chart-border)', background: 'var(--chart-bg)' }}
      >
        <button
          onClick={() => setLocation('/')}
          className="flex items-center gap-1.5 text-xs transition-colors hover:opacity-80"
          style={{ color: 'var(--chart-text)' }}
        >
          <ArrowLeft size={14} />
          {t('detail.back')}
        </button>
        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </div>

      <CoinHeader coin={coin} symbol={symbol} />

      <div className={`flex flex-1 min-h-0 overflow-hidden ${sideLeft ? 'flex-row-reverse' : ''}`}>
        <div className="flex-1 min-w-0 flex flex-col p-3">
          <TradingChart
            symbol={symbol}
            initialTimeframe={initialTimeframe}
            onKlinesLoaded={feed.onKlinesLoaded}
            onLiveKline={feed.onLiveKline}
          />
        </div>

        <div
          className={`w-[360px] shrink-0 ${sideLeft ? 'border-r' : 'border-l'} overflow-hidden hidden lg:block`}
          style={{ borderColor: 'var(--chart-border)', background: 'var(--chart-bg)' }}
        >
          <DetailSidebar coin={coin} analysis={analysis} loading={!coin?.indicatorsLoaded}
            live={feed.live} chartInterval={feed.chartInterval} />
        </div>
      </div>

      <div className="lg:hidden border-t h-[320px] overflow-hidden" style={{ borderColor: 'var(--chart-border)' }}>
        <DetailSidebar coin={coin} analysis={analysis} loading={!coin?.indicatorsLoaded}
          live={feed.live} chartInterval={feed.chartInterval} />
      </div>
    </div>
  );
}
