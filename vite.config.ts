import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

/**
 * `import.meta.dirname` only exists on Node >= 20.11 — on anything older it is
 * `undefined` and every path.resolve() below throws, failing the build with a
 * bare exit code 1. Deriving it from import.meta.url works on every Node that
 * can run Vite, so the build no longer depends on the host's Node version.
 */
const configDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * PORT/BASE_PATH are optional. They exist so a host that dictates the port
 * (Netlify preview, a container, a reverse proxy under a sub-path) can inject
 * them; local dev and CI builds fall back to the Vite defaults.
 */
const rawPort = process.env.PORT;
const port = Number(rawPort ?? 5173);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH ?? "/";

/**
 * Trading Engine nüvəsinin imzası — backend-in scripts/sync-engine.mjs ilə EYNİ
 * alqoritm (fayl siyahısı, CRLF→LF, sha256). Backend hər cavabda engine.hash
 * qaytarır; uyğun gəlmirsə (deploy fərqi) panel server nəticəsini göstərmir,
 * brauzerdə hesablayır. Siyahı backend-dəki CORE_FILES ilə eyni qalmalıdır.
 */
const ENGINE_CORE_FILES = [
  "indicators/library/math.ts",
  "indicators/engine/types.ts",
  "indicators/engine/settings.ts",
  "indicators/engine/series.ts",
  "indicators/engine/structure.ts",
  "indicators/engine/divergence.ts",
  "indicators/engine/regime.ts",
  "indicators/engine/mtf.ts",
  "indicators/engine/risk.ts",
  "indicators/engine/events.ts",
  "indicators/engine/stats.ts",
  "indicators/engine/engine.ts",
  "indicators/engine/summary.ts",
];
function engineCoreHash(): string {
  const combined = createHash("sha256");
  for (const f of ENGINE_CORE_FILES) {
    const text = readFileSync(path.resolve(configDir, "src", f), "utf8").replace(/\r\n/g, "\n");
    combined.update(`${f}\n${createHash("sha256").update(text).digest("hex")}\n`);
  }
  return combined.digest("hex");
}

/**
 * Dev-only proxy target for the API. Unused by default — the app calls the
 * backend directly (see src/services/apiBase.ts). It only comes into play
 * with VITE_API_URL=proxy, which is the way to dodge CORS in dev or to work
 * against a local backend (API_PROXY_TARGET=http://localhost:3000).
 */
const apiProxyTarget =
  process.env.API_PROXY_TARGET ??
  "https://crypto-scanner-back-production.up.railway.app";

export default defineConfig(({ command }) => ({
  base: basePath,
  plugins: [react(), tailwindcss()],
  define: {
    __ENGINE_HASH__: JSON.stringify(engineCoreHash()),
  },
  // Production build only: strip console.* and debugger from the bundle so
  // operational hints (asset counts, API error objects, "restart the API"
  // notes) never reach a hostile client's DevTools. Dev keeps them.
  esbuild: command === "build" ? { drop: ["console", "debugger"] } : {},
  resolve: {
    alias: {
      "@": path.resolve(configDir, "src"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: configDir,
  build: {
    outDir: path.resolve(configDir, "dist"),
    emptyOutDir: true,
    // No public source maps: they would republish readable source and the
    // original file layout to anyone. Not a "secret" (the logic is inferable
    // from the bundle regardless), but there is no reason to hand it over.
    sourcemap: false,
  },
  server: {
    port,
    strictPort: false,
    host: "0.0.0.0",
    allowedHosts: true,
    fs: {
      strict: true,
    },
    proxy: {
      // Same-origin /api so the browser never sees a cross-origin call.
      // Only reached when VITE_API_URL=proxy.
      "/api": {
        target: apiProxyTarget,
        changeOrigin: true,
        secure: true,
        configure: (proxy) => {
          proxy.on("proxyRes", (proxyRes, req) => {
            if (req.url?.includes("/klines/stream")) {
              proxyRes.headers["cache-control"] = "no-cache";
              proxyRes.headers["x-accel-buffering"] = "no";
            }
          });
        },
      },
      // Dev-only direct Binance passthrough. In production the same calls go
      // through the backend's /api/binance proxy.
      "/binance-api": {
        target: "https://api.binance.com",
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/binance-api/, "/api/v3"),
      },
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
}));
