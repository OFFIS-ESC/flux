// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für den Verbrauch einzelner Geräte und Räume.

import { beschreibungZu } from "../geraete/bausteine/beschreibungen.js";
import { Router } from "express";
import * as db from "../db.js";
import { getConsumerCurrentSlot, getSources } from "../poller.js";
import { isoToday } from "./gemeinsam.js";

export const router = Router();

// Verbraucher-Tagesverlauf: 96 Viertelstundenwerte (kWh) eines Geräts für einen Tag.
router.get("/api/consumer/:id/day", (req, res) => {
  const id = req.params.id;
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : isoToday();
  const { von, bis } = db.dayBounds(date);
  const rows = db.getConsumerViertelstunden(id, von, bis);
  const values = new Array(96).fill(0);
  for (const r of rows) {
    const t = r.ts.slice(11); // HH:MM
    const [h, m] = t.split(":").map(Number);
    let idx = Math.round((h * 60 + m) / 15) - 1; // Ende-Zeitstempel -> Slot-Index
    if (idx < 0) idx = 95;
    if (idx >= 0 && idx < 96) values[idx] = r.verbrauch;
  }

  const src = getSources().find((s) => s.id === id);
  const bidirectional = src?.role === "acBattery" || src?.role === "batteryOut";
  // Laufende (angefangene) Viertelstunde ergänzen, falls der angefragte Tag heute
  // ist: Der bisher aufgelaufene Verbrauch dieses Slots steht noch nicht in der
  // DB (wird erst beim VS-Wechsel geschrieben), soll aber schon sichtbar sein.
  if (date === isoToday()) {
    const cur = getConsumerCurrentSlot(id);
    if (cur.slotIndex >= 0 && cur.slotIndex < 96 && cur.kwh > 0) {
      values[cur.slotIndex] = cur.kwh;
    }
  }

  const summe = values.reduce((a, b) => a + b, 0);

  // Bidirektionale Speicher: zusätzlich die Einspeise-Serie (unter "<id>::feedin")
  // laden, damit Bezug und Einspeisung getrennt dargestellt werden können.
  let feedinValues: number[] | undefined;
  let feedinSumme: number | undefined;
  if (bidirectional) {
    const fid = `${id}::feedin`;
    feedinValues = new Array(96).fill(0);
    for (const r of db.getConsumerViertelstunden(fid, von, bis)) {
      const [h, m] = r.ts.slice(11).split(":").map(Number);
      let idx = Math.round((h * 60 + m) / 15) - 1;
      if (idx < 0) idx = 95;
      if (idx >= 0 && idx < 96) feedinValues[idx] = r.verbrauch;
    }

    if (date === isoToday()) {
      const cur = getConsumerCurrentSlot(fid);
      if (cur.slotIndex >= 0 && cur.slotIndex < 96 && cur.kwh > 0) feedinValues[cur.slotIndex] = cur.kwh;
    }
    feedinSumme = feedinValues.reduce((a, b) => a + b, 0);
  }

  res.json({
    id,
    date,
    label: src?.label ?? id,
    icon: src?.icon ?? null,
    room: src?.room ?? null,
    values,
    summe,
    bidirectional,
    feedinValues,
    feedinSumme,
  });
});

// Aggregierter Verbrauch EINES Geräts über Monat oder Jahr.
//  gran=monat: Balken je Kalendertag des Monats von `date` (YYYY-MM-..).
//  gran=jahr:  Balken je Kalendermonat des Jahres von `date` (YYYY-..).
// Liefert die Balken (bucket + kWh) und die Gesamtsumme über den Zeitraum.
router.get("/api/consumer/:id/range", (req, res) => {
  const id = req.params.id;
  const gran = req.query.gran === "jahr" ? "jahr" : "monat";
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : isoToday();
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  let vonDate: string, bisDate: string, einteilung: "tag" | "monat";
  if (gran === "jahr") {
    vonDate = `${year}-01-01`;
    bisDate = `${year}-12-31`;
    einteilung = "monat";
  } else {
    const p = (n: number) => String(n).padStart(2, "0");
    const lastDay = new Date(year, month, 0).getDate();
    vonDate = `${year}-${p(month)}-01`;
    bisDate = `${year}-${p(month)}-${p(lastDay)}`;
    einteilung = "tag";
  }

  const von = db.dayBounds(vonDate).von;
  const bis = db.dayBounds(bisDate).bis;
  const rows = db.getConsumerBuckets(id, von, bis, einteilung);
  const map: Record<string, number> = {};
  for (const r of rows) map[r.bucket] = r.kwh;

  // Bidirektionale Speicher: zusätzlich die Einspeise-/Entlade-Serie (::feedin)
  // aggregieren, damit im Monats-/Jahreschart nicht nur der Ladevorgang, sondern
  // auch die Entladung sichtbar ist.
  const src = getSources().find((s) => s.id === id);
  const bidirectional = src?.role === "acBattery" || src?.role === "batteryOut";
  const feedinMap: Record<string, number> = {};
  if (bidirectional) {
    for (const r of db.getConsumerBuckets(`${id}::feedin`, von, bis, einteilung)) feedinMap[r.bucket] = r.kwh;
  }

  // Vollständige, lückenlose Bucket-Liste erzeugen (Tage bzw. Monate ohne Daten
  // als 0), damit das Balkendiagramm eine feste Achse hat.
  const buckets: Array<{ bucket: string; label: string; kwh: number; feedin?: number }> = [];
  const zweistellig = (n: number) => String(n).padStart(2, "0");
  if (gran === "jahr") {
    const names = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
    for (let mo = 1; mo <= 12; mo++) {
      const key = `${year}-${zweistellig(mo)}`;
      buckets.push({
        bucket: key,
        label: names[mo - 1],
        kwh: map[key] ?? 0,
        ...(bidirectional ? { feedin: feedinMap[key] ?? 0 } : {}),
      });
    }
  } else {
    const lastDay = new Date(year, month, 0).getDate();
    for (let d = 1; d <= lastDay; d++) {
      const key = `${year}-${zweistellig(month)}-${zweistellig(d)}`;
      buckets.push({
        bucket: key,
        label: String(d),
        kwh: map[key] ?? 0,
        ...(bidirectional ? { feedin: feedinMap[key] ?? 0 } : {}),
      });
    }
  }

  const summe = buckets.reduce((a, b) => a + b.kwh, 0);
  const feedinSumme = bidirectional ? buckets.reduce((a, b) => a + (b.feedin ?? 0), 0) : undefined;
  res.json({ id, gran, date, label: src?.label ?? id, bidirectional, buckets, summe, feedinSumme });
});

// Liefert je Gerät eine Reihe mit 96 Viertelstundenwerten (kWh) plus Label/Icon.
router.get("/api/room/day", (req, res) => {
  const room = typeof req.query.room === "string" ? req.query.room : "";
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : isoToday();
  const { von, bis } = db.dayBounds(date);
  const OHNE = "Ohne Raum";
  // Alle Consumer-Quellen dieses Raums (untergeordnete Leistungsquellen außen vor).
  const geraete = getSources().filter(
    (s) =>
      (s.role === "consumer" ||
        s.role === "evcc" ||
        beschreibungZu(s.role)?.verbraucher ||
        s.role === "mitsubishiAc") &&
      !s.subordinateOf &&
      (s.room?.trim() || OHNE) === (room || OHNE),
  );

  const series = geraete.map((quelle) => {
    const values = new Array(96).fill(0);
    for (const r of db.getConsumerViertelstunden(quelle.id, von, bis)) {
      const [h, m] = r.ts.slice(11).split(":").map(Number);
      let idx = Math.round((h * 60 + m) / 15) - 1;
      if (idx < 0) idx = 95;
      if (idx >= 0 && idx < 96) values[idx] = r.verbrauch;
    }

    if (date === isoToday()) {
      const cur = getConsumerCurrentSlot(quelle.id);
      if (cur.slotIndex >= 0 && cur.slotIndex < 96 && cur.kwh > 0) values[cur.slotIndex] = cur.kwh;
    }
    return {
      id: quelle.id,
      label: quelle.label,
      icon: quelle.icon ?? null,
      deviceType: quelle.deviceType ?? null,
      values,
      summe: values.reduce((a, b) => a + b, 0),
    };
  });

  res.json({ room: room || OHNE, date, series });
});

// Alle Verbraucher eines Tages: je Gerät die 96 Viertelstundenwerte (kWh) samt
// Tagessumme und Raumzuordnung. Für vergangene Tage rein historisch; am heutigen
// Tag wird der laufende Slot ergänzt. Dient der Verbraucher-Tabelle mit
// Tagesauswahl und dem gestapelten Tagesdiagramm aller Verbraucher.
router.get("/api/consumers/day", (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : isoToday();
  const { von, bis } = db.dayBounds(date);
  const OHNE = "Ohne Raum";
  const heute = date === isoToday();
  // Verbraucher UND Speicher (AC-/DC-Speicher, Lader/Entlader) einbeziehen – auch
  // deaktivierte, damit die historische Tabelle dieselbe Geräteliste zeigt wie
  // die Live-Ansicht. Untergeordnete Leistungsquellen werden ausgelassen.
  const geraete = getSources().filter(
    (s) =>
      (s.role === "consumer" ||
        s.role === "batteryIn" ||
        s.role === "batteryOut" ||
        s.role === "acBattery" ||
        s.role === "evcc" ||
        beschreibungZu(s.role)?.verbraucher ||
        s.role === "mitsubishiAc") &&
      !s.subordinateOf,
  );

  const series = geraete.map((quelle) => {
    const values = new Array(96).fill(0);
    for (const r of db.getConsumerViertelstunden(quelle.id, von, bis)) {
      const [h, m] = r.ts.slice(11).split(":").map(Number);
      let idx = Math.round((h * 60 + m) / 15) - 1;
      if (idx < 0) idx = 95;
      if (idx >= 0 && idx < 96) values[idx] = r.verbrauch;
    }

    if (heute) {
      const cur = getConsumerCurrentSlot(quelle.id);
      if (cur.slotIndex >= 0 && cur.slotIndex < 96 && cur.kwh > 0) values[cur.slotIndex] = cur.kwh;
    }

    return {
      id: quelle.id,
      label: quelle.label,
      room: quelle.room?.trim() || OHNE,
      icon: quelle.icon ?? null,
      deviceType: quelle.deviceType ?? null,
      role: quelle.role ?? null,
      values,
      summe: values.reduce((a, b) => a + b, 0),
      disabled: quelle.enabled === false,
    };
  });

  res.json({ date, heute, series });
});
