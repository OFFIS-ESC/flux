// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Baut die Demo im Browser: Der Server von FLUX läuft dabei in einem Hintergrundprogramm der Seite. Was er sonst von
// Node.js bekommt, liefern die Dateien in src/node.
import { readdirSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";

const hier = (datei: string) => path.join(import.meta.dirname, datei);

// Aus src/node/stream-promises.ts wird der Ersatz für „node:stream/promises“, aus paket-express.ts der für „express“.
const ersatz = readdirSync(hier("src/node"))
  .filter((datei) => datei !== "ereignisse.ts")
  .map((datei) => {
    const name = datei.replace(".ts", "");
    const fuer = name.startsWith("paket-") ? name.slice(6) : `node:${name.replace("-", "/")}`;
    return { find: new RegExp(`^${fuer}$`), replacement: hier(`src/node/${datei}`) };
  });

export default defineConfig({
  base: "./",
  // Vite setzte hier sonst ein leeres Objekt ein.
  define: { "process.env": "globalThis.process.env" },
  resolve: {
    alias: [
      ...ersatz,
      { find: /^flux-server$/, replacement: hier("../server/src/index.ts") },
      { find: /^flux-server\/(.*)$/, replacement: hier("../server/src/$1") },
      { find: /^highs-paket$/, replacement: hier("../server/node_modules/highs/build/highs.js") },
      { find: /^highs-wasm$/, replacement: hier("../server/node_modules/highs/build/highs.wasm?url") },
    ],
  },
  // Ein Stück: Aufgeteilt liefen die Module in anderer Reihenfolge, und die Quellen würden vor dem Beispielhaus gelesen.
  worker: { format: "es", rolldownOptions: { output: { codeSplitting: false, strictExecutionOrder: true } } },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 5000,
    rolldownOptions: {
      input: { demo: hier("src/seite.ts") },
      output: { entryFileNames: "demo/[name]-[hash].js", assetFileNames: "demo/[name]-[hash][extname]" },
    },
    assetsDir: "demo",
    manifest: true,
  },
});
