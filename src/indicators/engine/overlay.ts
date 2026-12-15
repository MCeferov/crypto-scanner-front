/**
 * Qərar mühərrikinin nəticəsini qrafikə ötürmək üçün kiçik store. Panel
 * (EnginePanel) dərc edir, qrafik (useEngineChartOverlay) oxuyur. Eyni anda
 * yalnız bir detal səhifəsi açıq olduğu üçün tək slot kifayətdir.
 */
import { useSyncExternalStore } from 'react';
import type { SignalKind, Side } from './types';

export interface EngineOverlayMarker {
  time: number;
  kind: SignalKind;
  price: number;
  score: number;
}

export interface EngineOverlay {
  /** Hansı TF üçün hesablanıb — qrafik başqa TF-dədirsə çəkilmir */
  tf: string;
  markers: EngineOverlayMarker[];
  trade: { side: Side; entry: number; stop: number; tp: number[] } | null;
}

let current: EngineOverlay | null = null;
const listeners = new Set<() => void>();

export function publishEngineOverlay(next: EngineOverlay | null): void {
  current = next;
  listeners.forEach(l => l());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function useEngineOverlay(): EngineOverlay | null {
  return useSyncExternalStore(subscribe, () => current, () => current);
}
