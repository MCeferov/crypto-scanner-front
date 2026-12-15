import React, { useMemo, useEffect, useCallback, useRef } from 'react';
import { useRoute, useLocation } from 'wouter';
import { ArrowLeft } from 'lucide-react';
import { useMarket } from '../context/MarketContext';
import { useT } from '../context/LocaleContext';
import { TradingChart } from '../components/Chart/TradingChart';
import { CoinHeader } from '../components/CoinDetail/CoinHeader';
import { DetailSidebar, useChartFeed } from '../components/Engine/DetailSidebar';
import { useEngineSettings } from '../indicators/engine/store';
import { ThemeToggle } from '../components/ThemeToggle';
import { LanguageSwitcher } from '../components/Controls/LanguageSwitcher';
import { analyzeFromCoin } from '../services/aiAnalysis';
import { batchKlinesFromServer, toKlineAssetRef } from '../services/klineBatchApi';
import type { Kline } from '../services/binanceApi';
import type { AssetType } from '../types/asset';

export function AssetDetailPage() {
  const [, params] = useRoute('/asset/:type/:symbol');
  const [, setLocation] = useLocation();
  const { coins, visibleRsiCols, syncAssetKlines } = useMarket();
  const t = useT();

  const type = (params?.type ?? '') as AssetType;
  const symbol = params?.symbol?.toUpperCase() ?? '';
  const initialTimeframe = visibleRsiCols[0] ?? '1m';

  const asset = useMemo(
    () => coins.find(c => c.type === type && c.baseAsset.toUpperCase() === symbol) ?? null,
    [coins, type, symbol],
  );

  const assetIdForSync = asset?.id ?? null;
  const syncKlines = useCallback((interval: string, klines: Kline[]) => {
    if (!assetIdForSync) return;
    syncAssetKlines(assetIdForSync, { [interval]: klines });
  }, [assetIdForSync, syncAssetKlines]);
  const feed = useChartFeed(syncKlines);
  const [engineSettings] = useEngineSettings();
  const sideLeft = engineSettings.panelSide === 'left';

  // Fetch fresh klines ONCE per asset id. Depending on the `asset` object
  // itself would loop forever: syncAssetKlines produces a new coin object,
  // which produces a new `asset`, which would re-fire this effect.
  const fetchedForRef = useRef<string | null>(null);
  const assetId = asset?.id ?? null;
  const assetType = asset?.type ?? null;
  useEffect(() => {
    if (!asset || !assetId || assetType === 'crypto') return;
    if (fetchedForRef.current === assetId) return;
    fetchedForRef.current = assetId;
    const ref = toKlineAssetRef(asset);
    void batchKlinesFromServer([ref], ['1m', '5m', '15m', '1h', '4h'], true).then(map => {
      const klines = map.get(assetId);
      if (klines) syncAssetKlines(assetId, klines);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetId, assetType, syncAssetKlines]);

  const analysis = useMemo(() => {
    if (!asset || !asset.indicatorsLoaded) return null;
    return analyzeFromCoin(asset, t);
  }, [asset, t]);

  useEffect(() => {
    if (type === 'crypto' && symbol) {
      const sym = symbol.endsWith('USDT') ? symbol : `${symbol}USDT`;
      setLocation(`/coin/${sym}`);
    }
  }, [type, symbol, setLocation]);

  if (!type || !symbol) {
    return (
      <div className="flex items-center justify-center h-screen" style={{ color: 'var(--chart-text)' }}>
        {t('detail.notFound')}
      </div>
    );
  }

  if (type === 'crypto') return null;

  const chartSymbol = asset?.symbol ?? symbol;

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

      <CoinHeader coin={asset} symbol={chartSymbol} />

      {!asset ? (
        <div className="flex-1 flex items-center justify-center" style={{ color: 'var(--chart-text-dim)' }}>
          {t('detail.notFound')}
        </div>
      ) : (
        <div className={`flex flex-1 min-h-0 overflow-hidden ${sideLeft ? 'flex-row-reverse' : ''}`}>
          <div className="flex-1 min-w-0 flex flex-col p-3">
            <TradingChart
              symbol={chartSymbol}
              type={type}
              initialTimeframe={initialTimeframe}
              onKlinesLoaded={feed.onKlinesLoaded}
              onLiveKline={feed.onLiveKline}
            />
          </div>

          <div
            className={`w-[360px] shrink-0 ${sideLeft ? 'border-r' : 'border-l'} overflow-hidden hidden lg:block`}
            style={{ borderColor: 'var(--chart-border)', background: 'var(--chart-bg)' }}
          >
            <DetailSidebar coin={asset} analysis={analysis} loading={!asset.indicatorsLoaded}
              live={feed.live} chartInterval={feed.chartInterval} />
          </div>
        </div>
      )}

      {asset && (
        <div className="lg:hidden border-t h-[320px] overflow-hidden" style={{ borderColor: 'var(--chart-border)' }}>
          <DetailSidebar coin={asset} analysis={analysis} loading={!asset.indicatorsLoaded}
            live={feed.live} chartInterval={feed.chartInterval} />
        </div>
      )}
    </div>
  );
}
