import React from 'react';
import { applyExecPreset, ALERT_TYPES, DEFAULT_SETTINGS, type EngineSettings } from '../../indicators/engine/settings';
import { GROUP_KEYS, GROUP_LABELS } from '../../indicators/engine/types';
import { NumInput, Select, Toggle } from './ui';

export function EngineSettingsForm({ s, set }: { s: EngineSettings; set: (p: Partial<EngineSettings>) => void }) {
  const sub = (title: string) => (
    <p className="mt-2 mb-1 text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--chart-text-dim)' }}>{title}</p>
  );

  const askNotify = async (on: boolean) => {
    if (on && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try { await Notification.requestPermission(); } catch { /* ignore */ }
    }
    set({ browserNotifications: on });
  };

  return (
    <div>
      {sub('Siqnal')}
      <Select label="Execution mode" value={s.execMode}
        options={[{ value: 'aggressive', label: 'Aggressive' }, { value: 'balanced', label: 'Balanced' }, { value: 'conservative', label: 'Conservative' }]}
        onChange={v => set(applyExecPreset(s, v))} />
      <Select label="Signal mode" value={s.signalMode}
        options={[{ value: 'both', label: 'Early + Confirmed' }, { value: 'confirmed', label: 'Yalnız Confirmed' }, { value: 'early', label: 'Yalnız Early' }]}
        onChange={v => set({ signalMode: v })} />
      <Select label="Repaint rejimi" value={s.repaintMode}
        options={[{ value: 'safe', label: 'SAFE (bağlanmış şam)' }, { value: 'fast', label: 'FAST (intrabar)' }]}
        onChange={v => set({ repaintMode: v })} />
      <Select label="Strategiya" value={s.strategy}
        options={[{ value: 'auto', label: 'Auto (rejimə görə)' }, { value: 'trend', label: 'Trend Following' }, { value: 'reversal', label: 'Reversal' }, { value: 'breakout', label: 'Breakout' }]}
        onChange={v => set({ strategy: v })} />
      <NumInput label="Min siqnal balı" value={s.minScore} onChange={v => set({ minScore: v })} min={40} max={100} />
      <NumInput label="Bal sərhədi min" value={s.minScoreMin} onChange={v => set({ minScoreMin: v })} />
      <NumInput label="Bal sərhədi max" value={s.minScoreMax} onChange={v => set({ minScoreMax: v })} />
      <NumInput label="EARLY ofset" value={s.earlyOffset} onChange={v => set({ earlyOffset: v })} />
      <NumInput label="Sinxron pəncərə (şam)" value={s.syncWindow} onChange={v => set({ syncWindow: v })} />
      <NumInput label="Pəncərə min / max" value={s.syncWindowMin} onChange={v => set({ syncWindowMin: v })} />
      <NumInput label="" value={s.syncWindowMax} onChange={v => set({ syncWindowMax: v })} />
      <Toggle label="Adaptiv parametrlər" value={s.adaptive} onChange={v => set({ adaptive: v })} />
      <Toggle label="MTF filtri" value={s.useMtf} onChange={v => set({ useMtf: v })} />
      <Toggle label="Xəbər filtri (manual blok)" value={s.newsBlock} onChange={v => set({ newsBlock: v })}
        title="Avtomatik xəbər aşkarlanması yoxdur. Mühüm xəbərdən əvvəl bunu əl ilə aktiv edin — bütün yeni siqnallar bloklanır." />

      {sub('İndikator (qrup) çəkiləri')}
      {GROUP_KEYS.map(g => (
        <NumInput key={g} label={GROUP_LABELS[g]} value={s.weights[g]} step={0.1}
          onChange={v => set({ weights: { ...s.weights, [g]: v } })} />
      ))}

      {sub('SL / TP / idarəetmə')}
      <NumInput label="ATR vuruğu (SL)" value={s.atrMult} step={0.1} onChange={v => set({ atrMult: v })} />
      <NumInput label="ATR vuruğu min" value={s.atrMultMin} step={0.1} onChange={v => set({ atrMultMin: v })} />
      <NumInput label="ATR vuruğu max" value={s.atrMultMax} step={0.1} onChange={v => set({ atrMultMax: v })} />
      <NumInput label="TP1 (R)" value={s.tpRatios[0]} step={0.1} onChange={v => set({ tpRatios: [v, s.tpRatios[1], s.tpRatios[2]] })} />
      <NumInput label="TP2 (R)" value={s.tpRatios[1]} step={0.1} onChange={v => set({ tpRatios: [s.tpRatios[0], v, s.tpRatios[2]] })} />
      <NumInput label="TP3 (R)" value={s.tpRatios[2]} step={0.1} onChange={v => set({ tpRatios: [s.tpRatios[0], s.tpRatios[1], v] })} />
      <Toggle label="Partial TP" value={s.partialTp} onChange={v => set({ partialTp: v })} />
      <NumInput label="TP1 payı" value={s.tpSplit[0]} step={0.05} onChange={v => set({ tpSplit: [v, s.tpSplit[1], s.tpSplit[2]] })} />
      <NumInput label="TP2 payı" value={s.tpSplit[1]} step={0.05} onChange={v => set({ tpSplit: [s.tpSplit[0], v, s.tpSplit[2]] })} />
      <NumInput label="TP3 payı" value={s.tpSplit[2]} step={0.05} onChange={v => set({ tpSplit: [s.tpSplit[0], s.tpSplit[1], v] })} />
      <NumInput label="Min R:R" value={s.minRR} step={0.1} onChange={v => set({ minRR: v })} />
      <Toggle label="TP1-dən sonra break-even" value={s.breakEvenAfterTp1} onChange={v => set({ breakEvenAfterTp1: v })} />
      <Select label="Trailing stop" value={s.trailing}
        options={[{ value: 'off', label: 'Söndür' }, { value: 'atr', label: 'ATR' }, { value: 'structure', label: 'Struktur' }]}
        onChange={v => set({ trailing: v })} />
      <NumInput label="Trailing ATR vuruğu" value={s.trailAtrMult} step={0.1} onChange={v => set({ trailAtrMult: v })} />
      <NumInput label="Cooldown (şam)" value={s.cooldownBars} onChange={v => set({ cooldownBars: v })} />

      {sub('Money management')}
      <Select label="Bazar" value={s.marketType}
        options={[{ value: 'spot', label: 'Spot' }, { value: 'futures', label: 'Futures' }]}
        onChange={v => set({ marketType: v })} />
      <NumInput label="Balans" value={s.balance} onChange={v => set({ balance: v })} suffix="$" />
      <Select label="Mövqe ölçüsü" value={s.sizeMode}
        options={[{ value: 'risk', label: 'Risk %' }, { value: 'fixed', label: 'Sabit məbləğ' }]}
        onChange={v => set({ sizeMode: v })} />
      <NumInput label="Risk / əməliyyat" value={s.riskPct} step={0.1} onChange={v => set({ riskPct: v })} suffix="%" />
      <NumInput label="Sabit məbləğ" value={s.fixedNotional} onChange={v => set({ fixedNotional: v })} suffix="$" />
      <NumInput label="Leverage" value={s.leverage} onChange={v => set({ leverage: v })} suffix="×" />
      <NumInput label="Komissiya (tərəf)" value={s.feePct} step={0.01} onChange={v => set({ feePct: v })} suffix="%" />
      <NumInput label="Sürüşmə" value={s.slippagePct} step={0.01} onChange={v => set({ slippagePct: v })} suffix="%" />

      {sub('Alert-lər')}
      <Toggle label="Alert-lər aktiv" value={s.alertsEnabled} onChange={v => set({ alertsEnabled: v })} />
      <Toggle label="Brauzer bildirişi" value={s.browserNotifications} onChange={v => { void askNotify(v); }} />
      <div className="grid grid-cols-2 gap-x-2">
        {ALERT_TYPES.map(a => (
          <Toggle key={a} label={a.replace(/_/g, ' ')} value={s.alertTypes[a]}
            onChange={v => set({ alertTypes: { ...s.alertTypes, [a]: v } })} />
        ))}
      </div>

      {sub('Dashboard')}
      <Select label="Panel mövqeyi" value={s.panelSide}
        options={[{ value: 'right', label: 'Sağ' }, { value: 'left', label: 'Sol' }]}
        onChange={v => set({ panelSide: v })} />
      <Toggle label="Kompakt görünüş" value={s.compact} onChange={v => set({ compact: v })} />
      <Toggle label="Siqnalları qrafikdə göstər" value={s.chartMarkers} onChange={v => set({ chartMarkers: v })} />

      <button
        type="button"
        className="mt-2 w-full rounded border px-2 py-1 text-[11px]"
        style={{ borderColor: 'var(--chart-border)', color: 'var(--chart-text)' }}
        onClick={() => set(DEFAULT_SETTINGS)}
      >
        Balanced ilkin parametrlərə qaytar
      </button>
    </div>
  );
}
