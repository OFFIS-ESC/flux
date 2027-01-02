// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Startet das Beispielhaus für die Browsertests und achtet auf Fehler im Browser.
//   import { expect, test } from "../haus";
//   test("…", async ({ page, oeffne }) => { await oeffne("wetter"); … });
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test as basis } from "@playwright/test";

export { expect, type Page } from "@playwright/test";

const SERVER = path.join(import.meta.dirname, "../server/dist/index.js");
// Diese Meldungen kommen vom Netz des Rechners oder von fremden Seiten und sagen nichts über FLUX.
const UNWICHTIG = /Failed to load resource|ERR_(INTERNET|NAME|TUNNEL|CONNECTION)|net::/;

function freierPort(): Promise<number> {
  return new Promise((fertig, fehler) => {
    const probe = createServer();
    probe.once("error", fehler);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => fertig(port));
    });
  });
}

// Startet FLUX mit dem Beispielhaus in einem eigenen Ordner. Ergebnis: Adresse und Funktion zum Beenden.
async function starteHaus(): Promise<{ adresse: string; beende: () => void }> {
  if (!existsSync(SERVER)) throw new Error("FLUX ist nicht gebaut. „npm run test:browser“ erledigt das mit.");
  const ordner = mkdtempSync(path.join(tmpdir(), "flux-browsertest-"));
  const port = await freierPort();
  const adresse = `http://127.0.0.1:${port}`;
  let ausgabe = "";
  const prozess = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", SERVER], {
    env: { ...process.env, FLUX_DEMO: "1", FLUX_PORT: String(port), TMPDIR: ordner, TEMP: ordner },
  });
  prozess.stdout.on("data", (x) => (ausgabe += x));
  prozess.stderr.on("data", (x) => (ausgabe += x));
  const beende = () => {
    prozess.once("exit", () => rmSync(ordner, { recursive: true, force: true }));
    prozess.kill();
  };

  for (let versuch = 0; versuch < 150; versuch++) {
    if (prozess.exitCode != null) break;
    const da = await fetch(`${adresse}/api/health`).then(
      (r) => r.ok,
      () => false,
    );
    if (da) return { adresse, beende };
    await new Promise((weiter) => setTimeout(weiter, 200));
  }
  beende();
  throw new Error(`Das Beispielhaus ist nicht gestartet:\n${ausgabe.slice(-2000)}`);
}

interface ProTest {
  oeffne: (seite: string) => Promise<void>; // Seite nach ihrer Adresse hinter „#/“ öffnen
  wache: void; // läuft immer mit: kein Test darf einen Fehler im Browser hinterlassen
}

export const test = basis.extend<ProTest, { haus: string }>({
  haus: [
    async ({}, nutze) => {
      const { adresse, beende } = await starteHaus();
      await nutze(adresse);
      beende();
    },
    { scope: "worker", timeout: 60_000 },
  ],
  baseURL: async ({ haus }, nutze) => nutze(haus),
  oeffne: async ({ page }, nutze) => {
    await nutze(async (seite) => {
      await page.goto(`/#/${seite}`);
      await page.locator("main").waitFor();
    });
  },
  wache: [
    async ({ page }, nutze) => {
      const fehler: string[] = [];
      page.on("pageerror", (e) => fehler.push(e.stack ?? e.message));
      page.on("console", (m) => {
        if (m.type() === "error" && !UNWICHTIG.test(m.text())) fehler.push(m.text());
      });
      await nutze();
      if (fehler.length) throw new Error(`Fehler im Browser:\n${fehler.join("\n")}`);
    },
    { auto: true },
  ],
});
