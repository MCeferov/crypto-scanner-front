/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  /** Cədvəldəki kripto cütlərinin sayı (default 40, maksimum 100) */
  readonly VITE_CRYPTO_LIMIT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** Trading Engine nüvəsinin imzası (vite.config.ts) — backend engine.hash ilə müqayisə üçün */
declare const __ENGINE_HASH__: string;
