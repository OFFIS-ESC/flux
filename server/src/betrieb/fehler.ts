// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Unerwartete Programmfehler auffangen, festhalten und zeigen.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import type { Request, Response, NextFunction } from "express";
import * as db from "../db.js";
import { stoerung } from "./stoerungen.js";

const kurz = (e: any) =>
  String(e?.stack ?? e?.message ?? e)
    .split("\n")
    .slice(0, 4)
    .map((z) => z.trim())
    .join(" | ")
    .slice(0, 900);

const HILFE = "Wenn es öfter vorkommt, melde es bitte auf GitHub. Die Einzelheiten stehen unter Hilfe, Debugging.";

// Nicht behandelte Fehler abfangen und melden, statt FLUX zu beenden.
export function fangeProgrammfehler(): void {
  // Eine vergessene Fehlerbehandlung an einer Stelle soll nicht alles beenden.
  process.on("unhandledRejection", (fehler) => {
    console.error("Unerwarteter Fehler:", fehler);
    db.addLog(db.LOG_LEVELS.error, "server", `Unerwarteter Fehler: ${kurz(fehler)}`);
    stoerung("intern", {
      stufe: "warnung",
      ereignis: true,
      titel: "In FLUX ist ein unerwarteter Fehler aufgetreten",
      folge: "Eine einzelne Aufgabe wurde abgebrochen. FLUX läuft weiter.",
      tun: HILFE,
      detail: String((fehler as any)?.message ?? fehler).slice(0, 300),
    });
  });

  // Hier ist der Zustand des Programms ungewiss: festhalten und neu starten lassen.
  process.on("uncaughtException", (fehler) => {
    console.error("FLUX beendet sich nach einem Fehler:", fehler);
    try {
      db.addLog(db.LOG_LEVELS.error, "server", `Absturz: ${kurz(fehler)}`);
      db.setSettingRaw(
        "absturz",
        JSON.stringify({ am: Date.now(), text: String(fehler?.message ?? fehler).slice(0, 300) }),
      );
    } catch {
      /* steht auf der Konsole */
    }

    process.exit(1);
  });

  try {
    const absturz = JSON.parse(db.getSettingRaw("absturz") || "null");
    if (!absturz) return;
    db.setSettingRaw("absturz", "");
    stoerung("absturz", {
      stufe: "fehler",
      ereignis: true,
      titel: "FLUX ist abgestürzt und wurde neu gestartet",
      folge: "Für die Zeit dazwischen fehlen Messwerte, und es liefen keine Regeln.",
      tun: HILFE,
      detail: `${new Date(absturz.am).toLocaleString("de-DE")}: ${absturz.text}`,
    });
  } catch {
    /* unlesbarer Merker */
  }
}

// Letzte Station für Fehler in Routen: ins Protokoll schreiben und verständlich antworten.
export function schnittstellenFehler(e: unknown, req: Request, res: Response, _next: NextFunction): void {
  db.addLog(db.LOG_LEVELS.error, "server", `${req.method} ${req.path}: ${kurz(e)}`);
  if (res.headersSent) return void res.destroy();
  res.status(500).json({ ok: false, error: `FLUX konnte die Anfrage nicht ausführen: ${meldungVon(e)}` });
}
