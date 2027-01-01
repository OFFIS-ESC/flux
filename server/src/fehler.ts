// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Unerwartete Programmfehler auffangen, festhalten und zeigen.

import type { NextFunction, Request, Response, Router } from "express";
import * as db from "./db.js";
import { stoerung } from "./stoerungen.js";

const kurz = (e: any) => String(e?.stack ?? e?.message ?? e).split("\n").slice(0, 4).map((z) => z.trim()).join(" | ").slice(0, 900);
const HILFE = "Wenn es öfter vorkommt, melde es bitte auf GitHub. Die Einzelheiten stehen unter Hilfe, Debugging.";

// Nicht behandelte Fehler abfangen und melden, statt FLUX zu beenden.
export function fangeProgrammfehler(): void {
  // Eine vergessene Fehlerbehandlung an einer Stelle soll nicht alles beenden.
  process.on("unhandledRejection", (e) => {
    console.error("Unerwarteter Fehler:", e); db.addLog(db.LOG_LEVELS.error, "server", `Unerwarteter Fehler: ${kurz(e)}`);
    stoerung("intern", { stufe: "warnung", ereignis: true, titel: "In FLUX ist ein unerwarteter Fehler aufgetreten", folge: "Eine einzelne Aufgabe wurde abgebrochen. FLUX läuft weiter.", tun: HILFE, detail: String((e as any)?.message ?? e).slice(0, 300) });
  });
  // Hier ist der Zustand des Programms ungewiss: festhalten und neu starten lassen.
  process.on("uncaughtException", (e) => {
    console.error("FLUX beendet sich nach einem Fehler:", e);
    try { db.addLog(db.LOG_LEVELS.error, "server", `Absturz: ${kurz(e)}`); db.setSettingRaw("absturz", JSON.stringify({ am: Date.now(), text: String(e?.message ?? e).slice(0, 300) })); } catch { /* steht auf der Konsole */ }
    process.exit(1);
  });
  try {
    const a = JSON.parse(db.getSettingRaw("absturz") || "null"); if (!a) return;
    db.setSettingRaw("absturz", "");
    stoerung("absturz", { stufe: "fehler", ereignis: true, titel: "FLUX ist abgestürzt und wurde neu gestartet", folge: "Für die Zeit dazwischen fehlen Messwerte, und es liefen keine Regeln.", tun: HILFE, detail: `${new Date(a.am).toLocaleString("de-DE")}: ${a.text}` });
  } catch { /* unlesbarer Merker */ }
}

// Express 4 fängt Fehler in asynchronen Schnittstellen nicht. Hier landen sie beim
// zentralen Fehlerbehandler, und der Aufrufer bekommt eine Antwort.
export function fangeAsync(router: Router): Router {
  for (const ebene of (router as any).stack) for (const s of ebene.route?.stack ?? []) {
    const h = s.handle; s.handle = (q: Request, r: Response, next: NextFunction) => { const p = h(q, r, next); if (typeof p?.catch === "function") p.catch(next); };
  }
  return router;
}
// Letzte Station für Fehler in Routen: ins Protokoll schreiben und verständlich antworten.
export function schnittstellenFehler(e: any, req: Request, res: Response, _next: NextFunction): void {
  db.addLog(db.LOG_LEVELS.error, "server", `${req.method} ${req.path}: ${kurz(e)}`);
  if (res.headersSent) return void res.destroy();
  res.status(500).json({ ok: false, error: `FLUX konnte die Anfrage nicht ausführen: ${e?.message ?? e}` });
}
