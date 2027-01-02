import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

// Fassung dieser Oberfläche, wie der Server sie nennt: aus 810.0.0 wird v810.
const fassung = `v${String(JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version).split(".")[0]}`;

// „npm run dev“ im Hauptordner nennt den Port, wenn 3000 schon belegt ist.
const SERVER = `http://localhost:${process.env.FLUX_PORT || 3000}`;

export default defineConfig({
  // Relative Pfade, denn in Home Assistant liegt FLUX unter einem wechselnden Unterpfad.
  base: "./",
  plugins: [react()],
  define: { __FASSUNG__: JSON.stringify(fassung) },
  server: {
    // host: true bindet an alle Netzwerk-Interfaces (0.0.0.0),
    // damit der Dev-Server auch von anderen Geräten im LAN erreichbar ist
    // (sonst nur localhost / 127.0.0.1).
    host: true,
    // Was Server und Oberfläche gemeinsam nutzen, liegt in server/src/gemeinsam.
    fs: { allow: [".", "../server/src/gemeinsam", "../server/src/geraete/bausteine"] },
    // Im Dev-Modus Anfragen an den Server auf demselben Rechner durchreichen.
    proxy: {
      "/api": {
        target: SERVER,
        changeOrigin: true,
      },
      // Emulierte Shelly-Schnittstelle (Senken) ebenfalls ans Backend.
      "/sink": {
        target: SERVER,
        changeOrigin: true,
      },
    },
  },
});
