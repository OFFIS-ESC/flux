// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Regeln, Benachrichtigungen und externe Auslöser.

import { Router, type Request, type Response } from "express";
import { loeseAus, tokenGesetzt } from "../regeln/ausloeser.js";
import { nutzer, schutzAktiv, type Nutzer } from "../nutzer/auth.js";
import * as db from "../db.js";
import {
  auswahl,
  empfaengerVon,
  kanaele,
  kanalAngaben,
  neuesTopic,
  ordneZu,
  person,
  speichereKanaele,
  speicherePerson,
  waehle,
} from "../nutzer/nachrichten.js";
import { rechteVon } from "../nutzer/rechte.js";
import { sendNtfyTest, sendNtfyTestChannel } from "../nutzer/notify.js";
import {
  getActionStatus,
  getConditionStatus,
  getRuleActive,
  getRuleActiveSince,
  manualTrigger,
  PUSH_VARIABLES,
} from "../regeln/rules.js";

export const router = Router();

// --- Benachrichtigungen (ntfy) ---
router.get("/api/notify", (_req, res) => res.json(db.loadNotifySettings()));

router.post("/api/notify", (req, res) => {
  const s = req.body?.settings;
  if (!s || typeof s !== "object") {
    return res.status(400).json({ ok: false, error: "settings erwartet" });
  }
  db.saveNotifySettings(s);
  res.json({ ok: true, settings: db.loadNotifySettings() });
});

router.post("/api/notify/test", async (req, res) => {
  const channelId = typeof req.body?.channelId === "string" ? req.body.channelId : "";
  if (channelId) {
    const ch = db.loadNtfyChannels().find((c) => c.id === channelId);
    if (!ch) return res.status(400).json({ ok: false, error: "Kanal nicht gefunden" });
    if (!ch.topic.trim()) return res.status(400).json({ ok: false, error: "Kein Topic gesetzt" });
    const r = await sendNtfyTestChannel(ch);
    return r.ok ? res.json({ ok: true }) : res.status(400).json({ ok: false, error: r.error });
  }

  const antwort = await sendNtfyTest();
  if (antwort.ok) {
    res.json({ ok: true });
  } else {
    res.status(400).json({ ok: false, error: antwort.error });
  }
});

// Diagnose: setzt den Tageswechsel-Merker auf "gestern" zurück, sodass eine
// aktive Tageswechsel-Regel beim nächsten Auswertungszyklus (wenige Sekunden)
// garantiert auslöst. Damit lässt sich der tägliche Push testen, ohne bis
// Mitternacht zu warten.
router.post("/api/rules/trigger-daily-test", (_req, res) => {
  const d = new Date(Date.now() - 86_400_000);
  const gestern = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  db.setLastDailyTrigger(gestern);
  res.json({ ok: true, hinweis: "Merker auf gestern gesetzt; die Tageswechsel-Regel löst beim nächsten Zyklus aus." });
});

// --- Automatisierungsregeln ---
router.get("/api/rules", (req, res) => {
  const rules = db.loadRules();
  // Für die Kacheln genügt der Name. Was eine Regel prüft und schaltet, sehen nur Verwalter.
  if (rechteVon(req).stufe !== "verwalten") {
    return res.json(rules.map((r) => ({ id: r.id, name: r.name, enabled: r.enabled })));
  }
  const status = getConditionStatus();
  const actStatus = getActionStatus();
  // Regeln mit Live-Status (aktiv? Bedingungen grün/rot, Aktions-Zielzustände) anreichern.
  const enriched = rules.map((r) => ({
    ...r,
    active: getRuleActive(r.id),
    conditionStatus: status[r.id] ?? {},
    actionStatus: actStatus[r.id] ?? {},
  }));

  res.json(enriched);
});

// Liste der in Push-Nachrichten verwendbaren Platzhalter (für Info-Anzeige).
router.get("/api/push-variables", (_req, res) => {
  res.json({ variables: PUSH_VARIABLES });
});

router.post("/api/rules", (req, res) => {
  const rules = req.body?.rules;
  if (!Array.isArray(rules)) {
    return res.status(400).json({ ok: false, error: "rules-Array erwartet" });
  }
  db.saveRules(rules);
  res.json({ ok: true });
});

// Regelgruppen (Strukturierung der Automatisierungsregeln).
router.get("/api/rule-groups", (_req, res) => {
  res.json(db.loadRuleGroups());
});

router.post("/api/rule-groups", (req, res) => {
  const groups = req.body?.groups;
  if (!Array.isArray(groups)) {
    return res.status(400).json({ ok: false, error: "groups-Array erwartet" });
  }
  db.saveRuleGroups(groups);
  res.json({ ok: true });
});

// --- Empfänger ohne Nutzer, zum Beispiel ein Tablet im Flur ---
router.get("/api/notify/channels", (_req, res) => {
  res.json({ ok: true, channels: db.loadNtfyChannels() });
});

router.post("/api/notify/channels", (req, res) => {
  const arr = Array.isArray(req.body?.channels) ? req.body.channels : [];
  const clean = arr
    .filter((c: any) => c && typeof c.id === "string")
    .map((c: any) => ({
      id: String(c.id),
      name: String(c.name ?? "").slice(0, 60),
      server: String(c.server ?? "").slice(0, 200),
      topic: String(c.topic ?? "").slice(0, 120),
      priority: Number(c.priority) || 3,
      enabled: c.enabled !== false,
    }));

  db.saveNtfyChannels(clean);
  res.json({ ok: true });
});

router.get("/api/notify/routing", (_req, res) => {
  res.json({ ok: true, routing: db.loadNotifyRouting() });
});

router.post("/api/notify/routing", (req, res) => {
  const r = req.body?.routing && typeof req.body.routing === "object" ? req.body.routing : {};
  const clean: Record<string, string[]> = {};
  for (const k of Object.keys(r))
    if (Array.isArray(r[k])) clean[k] = r[k].filter((x: unknown) => typeof x === "string");
  db.saveNotifyRouting(clean);
  res.json({ ok: true });
});

// Die letzten 100 gesendeten und nicht gesendeten Push-Nachrichten, neueste zuerst.
router.get("/api/notify/log", (_req, res) => {
  res.json({ ok: true, eintraege: db.getPushLog() });
});

// Kanäle mit ihren Meldungen, dazu wer sie bekommt. Nur für Verwalter.
router.get("/api/notify/kanaele", (req, res) => {
  const leute = schutzAktiv() ? nutzer() : [];
  const wahl = leute.map((n) => ({
    n,
    an: new Set(auswahl(n).flatMap((k) => k.meldungen.filter((m) => m.an).map((m) => m.id))),
  }));

  res.json({
    ok: true,
    angaben: kanalAngaben(),
    kanaele: kanaele(true).map((k) => ({
      ...k,
      meldungen: k.meldungen.map((m) => ({ ...m, wer: wahl.filter((w) => w.an.has(m.id)).map((w) => w.n.name) })),
    })),
    personen: wahl.map(({ n: nutzer, an: eingeschaltete }) => {
      const empfang = person(nutzer.id).empfang;
      return {
        id: nutzer.id,
        name: nutzer.name,
        ich: nutzer.id === (rechteVon(req).nutzer ?? leute.find((x) => x.stufe === "verwalten")?.id),
        eingerichtet: !!empfang.topic,
        an: empfang.an,
        meldungen: eingeschaltete.size,
      };
    }),
  });
});

router.post("/api/notify/kanaele", (req, res) => {
  speichereKanaele(req.body);
  res.json({ ok: true, angaben: kanalAngaben() });
});

// Einen bisherigen Empfänger samt Auswahl einem Nutzer übergeben.
router.post("/api/notify/zuordnen", (req, res) => {
  const n = nutzer().find((x) => x.id === req.body?.nutzer);
  if (!n) return void res.status(404).json({ ok: false, error: "Wähle einen Nutzer." });
  const r = ordneZu(String(req.body?.kanal ?? ""), n, req.body?.trotzdem === true);
  res.status(r.ok ? 200 : 409).json(r);
});

// --- Nachrichten im eigenen Profil -------------------------------------------------
// Jeder ändert nur die eigenen Angaben. Verwalter können mit `fuer` auch die der anderen bearbeiten.
function wessen(req: Request, res: Response): Nutzer | undefined {
  const r = rechteVon(req);
  const f = req.method === "GET" ? req.query.fuer : req.body?.fuer;
  const nein = (s: number, error: string) => void res.status(s).json({ ok: false, error });
  if (!schutzAktiv()) return nein(400, "Ohne Anmeldung gibt es keine Nutzer. Schalte zuerst den Zugriffsschutz ein.");
  const ich = r.nutzer ? nutzer().find((n) => n.id === r.nutzer) : nutzer().find((n) => n.stufe === "verwalten");
  if (f == null || f === "" || f === ich?.id) return ich ?? nein(404, "Diesen Nutzer gibt es nicht mehr.");
  if (r.stufe !== "verwalten") return nein(403, "Die Einstellungen anderer Nutzer dürfen nur Verwalter ändern.");
  return nutzer().find((n) => n.id === f) ?? nein(404, "Diesen Nutzer gibt es nicht mehr.");
}

router.get("/api/profil/nachrichten", (req, res) => {
  if (!schutzAktiv()) return void res.json({ ok: true, ohneAnmeldung: true, kanaele: [] });
  const nutzer = wessen(req, res);
  if (!nutzer) return;
  const empfang = person(nutzer.id).empfang;
  const kanal = empfaengerVon(nutzer);
  res.json({
    ok: true,
    empfang: {
      an: empfang.an,
      topic: empfang.topic,
      priority: empfang.priority,
      ...(rechteVon(req).stufe === "verwalten" ? { server: empfang.server } : {}),
    },
    server: kanal.server,
    vorschlag: neuesTopic(),
    kanaele: auswahl(nutzer),
  });
});

router.post("/api/profil/nachrichten", (req, res) => {
  const nutzer = wessen(req, res);
  if (!nutzer) return;
  const koerper = req.body ?? {};
  const alt = person(nutzer.id).empfang;
  // FLUX ruft die Adresse des Servers selbst auf. Ändern darf sie deshalb nur ein Verwalter.
  if (koerper.empfang && typeof koerper.empfang === "object") {
    speicherePerson(nutzer.id, {
      empfang: {
        ...alt,
        ...koerper.empfang,
        server:
          rechteVon(req).stufe === "verwalten" && koerper.empfang.server !== undefined
            ? koerper.empfang.server
            : alt.server,
      },
    });
  }

  if (koerper.kanaele !== undefined || koerper.ausnahmen !== undefined)
    waehle(nutzer, koerper.kanaele, koerper.ausnahmen);
  res.json({ ok: true });
});

router.post("/api/profil/nachrichten/test", async (req, res) => {
  const n = wessen(req, res);
  if (!n) return;
  const c = empfaengerVon(n);
  if (!c.topic) return void res.status(400).json({ ok: false, error: "Es ist noch kein Topic eingetragen." });
  const r = await sendNtfyTestChannel(c);
  res.status(r.ok ? 200 : 400).json(r);
});

router.get("/api/rules/log", (req, res) => {
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
  res.json(db.getRuleLog(limit));
});

// Manuelles Starten/Stoppen einer Regel (unabhängig von Bedingungen/scharf).
router.post("/api/rules/:id/trigger", async (req, res) => {
  const start = req.body?.start !== false; // Default: starten
  const ok = await manualTrigger(req.params.id, start);
  res.status(ok ? 200 : 404).json({ ok });
});

// --- Externer Aktions-Trigger (für Taster/Geräte wie ESP32, Shortcuts, Node-RED) ---
// Löst eine Automatisierungsregel per NAME aus (einfacher als die interne ID). Optional
// per Token geschützt: ist in den Einstellungen ein Trigger-Token gesetzt, muss es als
// ?token=… oder Header "X-FLUX-Token" mitgegeben werden. GET wird ebenfalls akzeptiert,
// damit ein simpler Tastendruck (ein HTTP-GET) genügt.
async function externerTrigger(req: any, res: any): Promise<void> {
  const token = tokenGesetzt();
  if (token) {
    const mitgegeben =
      (typeof req.query?.token === "string" ? req.query.token : "") || req.headers?.["x-flux-token"] || "";
    if (mitgegeben !== token) {
      res.status(401).json({ ok: false, error: "Token fehlt oder falsch" });
      return;
    }
  }

  const name =
    typeof req.query?.name === "string" ? req.query.name : typeof req.body?.name === "string" ? req.body.name : "";
  const start = (req.query?.start ?? req.body?.start) !== "false" && (req.query?.start ?? req.body?.start) !== false;
  const ergebnis = await loeseAus(name, start, "HTTP");
  if (ergebnis.ok) {
    res.json(ergebnis);
  } else {
    res
      .status({ name: 400, regel: 404, token: 401, fehler: 500 }[ergebnis.fehler])
      .json({ ok: false, error: ergebnis.text });
  }
}

router.get("/api/trigger", externerTrigger);
router.post("/api/trigger", externerTrigger);

// Trigger-Token lesen/setzen (Absicherung des externen Triggers; leer = offen).
router.get("/api/trigger/token", (_req, res) => {
  res.json({ ok: true, token: db.getSettingRaw("externerTriggerToken") ?? "" });
});

router.post("/api/trigger/token", (req, res) => {
  const t = typeof req.body?.token === "string" ? req.body.token.trim() : "";
  db.setSettingRaw("externerTriggerToken", t);
  res.json({ ok: true, token: t });
});

// Gerade laufende (aktive) Regeln – für die Kacheln auf der Übersichtsseite.
// Enthält nur Regeln, die aktuell eingeschaltet sind, mit Startzeit.
router.get("/api/rules/running", (_req, res) => {
  const rules = db.loadRules();
  const running = rules
    .filter((r) => getRuleActive(r.id))
    .map((r) => ({
      id: r.id,
      name: r.name,
      showOnOverview: r.showOnOverview === true,
      startedAt: getRuleActiveSince(r.id),
    }));

  res.json(running);
});
