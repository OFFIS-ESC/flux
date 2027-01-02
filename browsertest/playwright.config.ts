// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Browsertests. Jede Datei in test/ bekommt ein eigenes frisches Beispielhaus, siehe haus.ts.
import { readdirSync } from "node:fs";
import { defineConfig } from "@playwright/test";

const inCI = !!process.env.CI;

export default defineConfig({
  testDir: "test",
  timeout: 60_000,
  expect: { timeout: 8_000 },
  workers: inCI ? 2 : 3,
  retries: inCI ? 1 : 0, // bleibt ein Fehler beim zweiten Mal aus, meldet der Bericht „flaky“
  forbidOnly: inCI,
  reporter: inCI ? [["list"], ["html", { open: "never" }]] : "list",
  outputDir: "ergebnis",
  use: {
    channel: process.env.FLUX_BROWSER ?? "chrome", // der installierte Browser, nichts wird heruntergeladen
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    viewport: { width: 1400, height: 1000 },
    contextOptions: { reducedMotion: "reduce" },
    actionTimeout: 8_000,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  // Ein Projekt je Datei: So teilen sich zwei Dateien nie ein Beispielhaus und stören sich nicht.
  projects: readdirSync(new URL("./test", import.meta.url))
    .filter((datei) => datei.endsWith(".spec.ts"))
    .map((datei) => ({ name: datei.replace(".spec.ts", ""), testMatch: datei })),
});
