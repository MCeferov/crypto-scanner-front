import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

export const GREEN = '#26a69a';
export const RED = '#ef5350';
export const AMBER = '#f3a52f';

export function Section({
  title, children, defaultOpen = true, right,
}: { title: string; children: React.ReactNode; defaultOpen?: boolean; right?: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b" style={{ borderColor: 'var(--chart-border)' }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-3 py-2 text-[11px] font-semibold uppercase tracking-wide"
        style={{ color: 'var(--chart-text)' }}
      >
        <span className="flex items-center gap-1">
          {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          {title}
        </span>
        {right}
      </button>
      {open && <div className="px-3 pb-3 text-xs" style={{ color: 'var(--chart-text)' }}>{children}</div>}
    </div>
  );
}

export function Row({ label, value, color, title }: {
  label: React.ReactNode; value: React.ReactNode; color?: string; title?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2 py-0.5" title={title}>
      <span style={{ color: 'var(--chart-text-dim)' }}>{label}</span>
      <span className="font-mono text-right" style={{ color: color ?? 'var(--chart-text)' }}>{value}</span>
    </div>
  );
}

export function ScoreBar({ label, value, color, marker }: { label: string; value: number; color: string; marker?: number }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="mb-1.5">
      <div className="flex justify-between text-[11px] mb-0.5">
        <span style={{ color: 'var(--chart-text-dim)' }}>{label}</span>
        <span className="font-mono font-semibold" style={{ color }}>{Math.round(v)}</span>
      </div>
      <div className="relative h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--chart-border)' }}>
        <div className="h-full rounded-full" style={{ width: `${v}%`, background: color }} />
        {marker !== undefined && (
          <div
            className="absolute top-0 h-full w-0.5"
            style={{ left: `${Math.max(0, Math.min(100, marker))}%`, background: 'var(--chart-text)' }}
            title={`Hədd ${marker}`}
          />
        )}
      </div>
    </div>
  );
}

export function Dot({ bias }: { bias: 1 | -1 | 0 }) {
  const c = bias === 1 ? GREEN : bias === -1 ? RED : 'var(--chart-text-dim)';
  return <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ background: c }} />;
}

export function Badge({ children, color, dashed }: { children: React.ReactNode; color: string; dashed?: boolean }) {
  return (
    <span
      className="inline-block font-bold rounded px-1.5 py-0.5 text-[10px] whitespace-nowrap"
      style={{ color, border: `1px ${dashed ? 'dashed' : 'solid'} ${color}` }}
    >
      {children}
    </span>
  );
}

export function NumInput({ label, value, onChange, step = 1, min, max, suffix }: {
  label: string; value: number; onChange: (v: number) => void;
  step?: number; min?: number; max?: number; suffix?: string;
}) {
  return (
    <label className="flex items-center justify-between gap-2 py-0.5">
      <span style={{ color: 'var(--chart-text-dim)' }}>{label}</span>
      <span className="flex items-center gap-1">
        <input
          type="number"
          className="w-20 rounded px-1.5 py-0.5 text-right font-mono text-[11px] bg-transparent border"
          style={{ borderColor: 'var(--chart-border)', color: 'var(--chart-text)' }}
          value={Number.isFinite(value) ? value : ''}
          step={step}
          min={min}
          max={max}
          onChange={e => {
            const v = parseFloat(e.target.value);
            if (Number.isFinite(v)) onChange(v);
          }}
        />
        {suffix && <span style={{ color: 'var(--chart-text-dim)' }}>{suffix}</span>}
      </span>
    </label>
  );
}

export function Select<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 py-0.5">
      <span style={{ color: 'var(--chart-text-dim)' }}>{label}</span>
      <select
        className="rounded px-1.5 py-0.5 text-[11px] bg-transparent border"
        style={{ borderColor: 'var(--chart-border)', color: 'var(--chart-text)', background: 'var(--chart-bg)' }}
        value={value}
        onChange={e => onChange(e.target.value as T)}
      >
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

export function Toggle({ label, value, onChange, title }: {
  label: string; value: boolean; onChange: (v: boolean) => void; title?: string;
}) {
  return (
    <label className="flex items-center justify-between gap-2 py-0.5 cursor-pointer" title={title}>
      <span style={{ color: 'var(--chart-text-dim)' }}>{label}</span>
      <input type="checkbox" checked={value} onChange={e => onChange(e.target.checked)} />
    </label>
  );
}

export const fmtPct = (v: number, d = 0) => `${(v * 100).toFixed(d)}%`;
export const fmtMoney = (v: number) => `${v >= 0 ? '' : '−'}$${Math.abs(v).toFixed(2)}`;
export const fmtPf = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '∞');
