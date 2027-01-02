// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Einstiegspunkt des Servers: Zugriffsschutz, API-Routen, Oberfläche und der Start der Dienste.

import { meldungVon } from "./gemeinsam/fehlermeldung.js";
import { demoGeraete } from "./demo.js"; // zuerst: legt im Demo-Modus die Datenbank an
import express from "express";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  authOeffentlich,
  authVerwaltung,
  haltBedienungFest,
  setzeStartpasswort,
  vomSelbenRechner,
  zugriffsschutz,
} from "./nutzer/auth.js";
import { getAllHubSubDevices } from "./geraete/ccu.js";
import { PORT } from "./config.js";
import * as db from "./db.js";
import { getSources, quellenFrisch, startPoller } from "./poller.js";
import { regelGesperrt } from "./homeassistant/bedienung.js";
import { starteSeitenleiste } from "./homeassistant/app.js";
import { stoppeHomeAssistant } from "./homeassistant/homeassistant.js";
import * as pvanlagen from "./strom/pvanlagen.js";
import { router as anlage } from "./routen/anlage.js";
import { router as auswertung } from "./routen/auswertung.js";
import { router as daten } from "./routen/daten.js";
import { router as energiemanagement } from "./routen/energiemanagement.js";
import { router as fahrplan } from "./routen/fahrplan.js";
import { router as geraete } from "./routen/geraete.js";
import { router as systeme } from "./routen/systeme.js";
import { router as oberflaeche } from "./routen/oberflaeche.js";
import { router as photovoltaik } from "./routen/photovoltaik.js";
import { router as preise } from "./routen/preise.js";
import { router as profile } from "./routen/profile.js";
import { router as quellen } from "./routen/quellen.js";
import { router as regeln } from "./routen/regeln.js";
import { router as sauger } from "./routen/sauger.js";
import { router as senken } from "./routen/senken.js";
import { router as sicherheit } from "./routen/sicherheit.js";
import { router as speicher } from "./routen/speicher.js";
import { router as system } from "./routen/system.js";
import { router as verbrauch } from "./routen/verbrauch.js";
import { router as waerme } from "./routen/waerme.js";
import { router as zaehler } from "./routen/zaehler.js";
import { router as waermepumpe } from "./routen/waermepumpe.js";
import { fangeProgrammfehler, schnittstellenFehler } from "./betrieb/fehler.js";
import { feinpruefung } from "./nutzer/rechte.js";
import { startSpotScheduler } from "./strom/spotprices.js";
import { starteDienste } from "./start.js";
import { APP_VERSION } from "./version.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
fangeProgrammfehler();
await setzeStartpasswort(); // bevor die erste Anfrage kommt
const app = express();
// Body-Limit großzügig: Der Daten-Import (Messwerte über lange Zeiträume) kann
// viele MB groß werden. Läuft rein lokal, daher unkritisch.
app.disable("x-powered-by");

// Der Starter auf demselben Rechner sieht zusätzlich Version und Zahl der Quellen mit
// aktuellen Messwerten. Daran erkennt er nach einem Update, ob alles läuft.
app.get("/api/health", (req, res) =>
  res.json({ ok: true, ...(vomSelbenRechner(req) ? { version: APP_VERSION, quellen: quellenFrisch() } : {}) }),
);

app.use(demoGeraete());
app.use(authOeffentlich());
app.use(zugriffsschutz);
app.use(express.json({ limit: "200mb" }));

app.use((req, _res, next) => {
  req.body ??= {};
  next();
}); // ohne Inhalt liefert Express 5 sonst undefined

app.use(authVerwaltung());

app.use(
  feinpruefung({
    istSchloss: (id) =>
      getAllHubSubDevices().some((d) => d.kind === "lock" && (d.id === id || d.channelId === id || d.gruppenId === id)),
    regelGesperrt: (id) => {
      const l = db.loadRules();
      const r = l.find((x) => x.id === id);
      return !!r && regelGesperrt(r, l);
    },
  }),
);

app.use(haltBedienungFest((id) => getSources().find((s) => s.id === id)?.label ?? String(id)));

// Unlesbare Anfragen verständlich beantworten statt mit einer HTML-Fehlerseite.
app.use((e: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (e?.type === "entity.too.large") {
    return void res.status(413).json({ ok: false, error: "Die Datei ist zu groß (höchstens 200 MB)." });
  }
  if (e?.type === "entity.parse.failed") {
    return void res.status(400).json({ ok: false, error: "Der Inhalt ist kein gültiges JSON." });
  }
  next(e);
});

// --- Schnittstellen, nach Themen aufgeteilt ---
for (const router of [
  auswertung,
  daten,
  energiemanagement,
  fahrplan,
  geraete,
  systeme,
  oberflaeche,
  photovoltaik,
  preise,
  profile,
  anlage,
  quellen,
  regeln,
  sauger,
  senken,
  sicherheit,
  speicher,
  system,
  verbrauch,
  waerme,
  waermepumpe,
  zaehler,
]) {
  app.use(router);
}

app.use(schnittstellenFehler);

// --- Statisches Frontend (gebautes Vite-Bundle) ---
const webDist = path.join(__dirname, "..", "..", "web", "dist");

// Die Startseite nennt die Dateien der aktuellen Fassung, der Browser fragt deshalb jedes Mal nach.
app.use(
  express.static(webDist, {
    setHeaders: (res, datei) => {
      if (datei.endsWith("index.html")) res.setHeader("Cache-Control", "no-cache");
    },
  }),
);

app.use("/api", (_req, res) => {
  res.status(404).json({ ok: false, error: "Diesen Endpunkt gibt es nicht." });
});

// Die Oberfläche hat nur eine Adresse, denn ihre Pfade sind relativ. In der Seitenleiste von
// Home Assistant liegt sie unter einem wechselnden Pfad.
app.get(/.*/, (req, res) =>
  res.redirect(
    `${String(req.headers["x-ingress-path"] ?? "")
      .replace(/[^\w/-]/g, "")
      .replace(/^\/*/, "/")
      .replace(/\/$/, "")}/`,
  ),
);

startPoller();
startSpotScheduler();
pvanlagen.startPrognoseScheduler();

// Falls beim Start Daten aus einer hems_old.db übernommen wurden: kurze Meldung
// (Konsole + Log). Sonst passiert nichts.
{
  const imp = db.getOldDbImportResult();
  if (imp.imported && imp.tables.length > 0) {
    const summe = imp.tables.reduce((a, t) => a + t.rows, 0);
    const detail = imp.tables
      .filter((t) => t.rows > 0)
      .map((t) => `${t.table}=${t.rows}`)
      .join(", ");
    const msg = `Daten aus hems_old.db übernommen: ${summe} Datensätze (${detail || "nur Einstellungen/keine neuen Zeilen"}).`;
    console.log(msg);
    try {
      db.addLog(db.LOG_LEVELS.info, "migration", msg);
    } catch {
      /* ignore */
    }
  } else if (imp.error) {
    const msg = `Übernahme aus hems_old.db fehlgeschlagen: ${imp.error}`;
    console.log(msg);
    try {
      db.addLog(db.LOG_LEVELS.warn, "migration", msg);
    } catch {
      /* ignore */
    }
  }
}

// Sauber beenden, wenn der Starter oder das Betriebssystem darum bittet.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    void stoppeHomeAssistant().finally(() => {
      try {
        db.schliesse();
      } catch {
        /* schon zu */
      }

      process.exit(0);
    });
  });
}

// "0.0.0.0" bindet an alle Netzwerk-Interfaces, damit das Backend auch
// von anderen Geräten im LAN erreichbar ist (nicht nur localhost).
void starteSeitenleiste(app);

// Nicht app.listen: Express 5 riefe starteDienste auch dann auf, wenn der Port belegt ist.
createServer(app)
  .listen(PORT, "0.0.0.0", () => starteDienste())
  .on("error", (e: any) => {
    console.error(
      e?.code === "EADDRINUSE"
        ? `Port ${PORT} ist schon belegt. Läuft FLUX bereits?`
        : `FLUX kann nicht starten: ${meldungVon(e)}`,
    );

    process.exit(1);
  });
