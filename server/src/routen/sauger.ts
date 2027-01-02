// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen der Saugroboter: Zustand, Karte, Reinigung, Aufträge, Wochenplan, Statistik.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { Router } from "express";
import * as db from "../db.js";
import { aendereConfig, hausRaeume, ladeConfig, liesAuswahl, liesZuordnung, naechster } from "../sauger/auftraege.js";
import { proben, suche, vorschlag } from "../gemeinsam/sauger/lage.js";
import {
  alleSauger,
  befehl,
  karteVon,
  pollSauger,
  reinige,
  rohKarte,
  speichereZonen,
  speichereZuordnung,
} from "../sauger/sauger.js";
import { listeGeraete } from "../sauger/dreame.js";
import { getSources } from "../poller.js";
import type { SourceConfig } from "../quellen/sources.js";

export const router = Router();

const planVon = (g: string) =>
  hausRaeume()
    .filter((r) => r.geschoss === g && r.punkte)
    .map((r) => ({ raum: r.id, punkte: r.punkte! }));

const letzte = (): Record<string, string> => {
  const d = new Date(Date.now() - 120 * 86400_000);
  const l: Record<string, string> = {};
  for (const r of db.getReinigungen(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`, "9999")) {
    if (r.fertig !== false) for (const x of r.raeume) l[x] ??= r.start;
  }
  return l;
};

const uebersicht = () => {
  const konfig = ladeConfig();
  const termine = konfig.plan
    .map((p) => ({ p, d: naechster(p) }))
    .filter((x) => x.d)
    .sort((a, b) => a.d!.getTime() - b.d!.getTime())[0];

  return {
    ok: true,
    sauger: alleSauger(),
    raeume: hausRaeume(),
    letzte: letzte(),
    auftraege: konfig.auftraege,
    plan: konfig.plan,
    imUrlaub: konfig.imUrlaub,
    naechster: termine ? { am: termine.d!.getTime(), auftrag: termine.p.auftrag } : null,
  };
};

router.get("/api/sauger", (_req, res) => {
  res.json(uebersicht());
});

router.get("/api/sauger/:id/karte", (req, res) => {
  const k = karteVon(req.params.id);
  res.json(k ? { ok: true, karte: k } : { ok: false, error: "Der Roboter hat noch keine Karte geliefert." });
});

// Passt die Karte des Roboters auf ein Geschoss? Liefert Lage und Vorschlag für die Räume, gespeichert wird nichts.
router.get("/api/sauger/:id/lage", (req, res) => {
  const karte = rohKarte(req.params.id);
  if (!karte) return void res.json({ ok: false, error: "Der Roboter hat noch keine Karte geliefert." });
  const geschosse =
    typeof req.query.geschoss === "string"
      ? [req.query.geschoss]
      : [
          ...new Set(
            hausRaeume()
              .filter((r) => r.punkte)
              .map((r) => r.geschoss),
          ),
        ];

  const messproben = proben(karte);
  const best = geschosse
    .flatMap((x) => {
      const r = planVon(x);
      const s = suche(messproben, r);
      return s ? [{ geschoss: x, ...s, raeume: vorschlag(s.passung, messproben, r) }] : [];
    })
    .sort((a, b) => b.guete - a.guete)[0];

  res.json(
    best ? { ok: true, ...best } : { ok: false, error: "In diesem Geschoss ist noch kein Grundriss gezeichnet." },
  );
});

// Vorschlag für die Räume zu einer von Hand eingestellten Lage.
router.post("/api/sauger/:id/vorschlag", (req, res) => {
  const k = rohKarte(req.params.id);
  const z = liesZuordnung(req.body);
  res.json(
    k && z
      ? { ok: true, raeume: vorschlag(z.passung, proben(k), planVon(z.geschoss)) }
      : { ok: false, error: "Karte oder Lage fehlt" },
  );
});

router.post("/api/sauger/:id/zuordnung", (req, res) => {
  const z = liesZuordnung(req.body);
  if (!z || !speichereZuordnung(req.params.id, z)) {
    return void res.status(400).json({ ok: false, error: "Karte oder Lage fehlt" });
  }
  res.json(uebersicht());
});

router.post("/api/sauger/:id/zonen", async (req, res) => {
  const r = await speichereZonen(req.params.id, req.body ?? {});
  res.json({ ok: r.ok, error: r.text });
});

router.post("/api/sauger/befehl", async (req, res) => {
  const r = await befehl(String(req.body?.id), req.body?.befehl);
  res.json({ ...uebersicht(), ok: r.ok, error: r.text });
});

// Sofort reinigen: entweder ein gespeicherter Auftrag oder Räume mit Art.
router.post("/api/sauger/reinigen", async (req, res) => {
  const auftrag = req.body?.auftrag ? (ladeConfig().auftraege.find((x) => x.id === req.body.auftrag) ?? null) : null;
  const auswahl = auftrag ?? liesAuswahl(req.body);
  if (!auswahl) {
    return void res
      .status(400)
      .json({ ok: false, error: req.body?.auftrag ? "Diesen Auftrag gibt es nicht mehr." : "Räume oder Art fehlen" });
  }

  const antworten = await reinige(auswahl, auftrag?.name ?? null, req.body?.warten === true);
  const gut = antworten.filter((x) => x.ok);
  const text = antworten
    .map((x) => (x.ok ? `„${x.roboter}“ ${x.text}.` : `${x.roboter ? `„${x.roboter}“: ` : ""}${x.text}`))
    .join(" ");
  res.json({
    ok: gut.length > 0,
    teilweise: gut.length > 0 && gut.length < antworten.length,
    text,
    error: gut.length ? undefined : text,
  });
});

// Aufträge, Wochenplan und die Einstellung für den Urlaub speichern.
router.post("/api/sauger/plan", (req, res) => {
  const { auftraege, plan, imUrlaub } = req.body ?? {};
  aendereConfig({
    ...(Array.isArray(auftraege) ? { auftraege } : {}),
    ...(Array.isArray(plan) ? { plan } : {}),
    ...(typeof imUrlaub === "boolean" ? { imUrlaub } : {}),
  });

  res.json(uebersicht());
});

// Einzelne Fahrten eines Zeitraums. Die Auswertung rechnet die Oberfläche.
router.get("/api/sauger/verlauf", (req, res) => {
  const t = /^\d{4}-\d{2}-\d{2}$/;
  const von = String(req.query.von ?? "");
  const bis = String(req.query.bis ?? "");
  if (!t.test(von) || !t.test(bis)) {
    return void res.status(400).json({ ok: false, error: "von und bis als JJJJ-MM-TT erwartet" });
  }
  res.json({ ok: true, fahrten: db.getReinigungen(von, `${bis}T23:59:59`) });
});

// Roboter im Konto des Herstellers suchen, bevor die Quelle gespeichert ist.
router.post("/api/sauger/suchen", async (req, res) => {
  try {
    const alt = getSources().find((s) => s.id === req.body?.id);
    const l = await listeGeraete({ ...alt, ...req.body } as SourceConfig);
    res.json({ ok: true, geraete: l.map(({ did, name, modell, online }) => ({ did, name, modell, online })) });
  } catch (e) {
    res.json({ ok: false, error: meldungVon(e) });
  }
});

// Roboter sofort abfragen.
router.post("/api/sauger/aktualisieren", async (_req, res) => {
  await Promise.all(
    getSources()
      .filter((s) => s.role === "sauger" && s.enabled)
      .map((s) => pollSauger(s, true).catch(() => null)),
  );

  res.json(uebersicht());
});
