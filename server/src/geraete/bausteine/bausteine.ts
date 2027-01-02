// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Lesen und Schalten aller Geräte, die als Baustein gebaut sind. Merkt sich den letzten Stand je Quelle.
import { meldungVon } from "../../gemeinsam/fehlermeldung.js";
import type { SourceConfig } from "../../quellen/sources.js";
import type { Anbindung, Geraet } from "./anbindung.js";
import { ANBINDUNGEN } from "./anbindungen.js";
import { beschreibungZu, type BausteinRolle } from "./beschreibungen.js";
import type { Beschreibung, Wert } from "./schnittstelle.js";

interface Anzeigezeile {
  label: string;
  value: Wert;
  unit: string;
}

interface Stand {
  ok: boolean;
  fehler?: string;
  werte: Record<string, Wert | undefined>;
}

const staende = new Map<string, Stand>();

function bausteinVon(quelle: SourceConfig): { beschreibung: Beschreibung<BausteinRolle>; anbindung: Anbindung } {
  const beschreibung = beschreibungZu(quelle.role);
  if (!beschreibung) throw new Error(`„${quelle.role}“ ist kein Baustein`);
  return { beschreibung, anbindung: ANBINDUNGEN[beschreibung.rolle] };
}

// Angaben der Quelle, mit den Vorgaben aus der Beschreibung für alles, was leer ist.
function geraetZu(quelle: SourceConfig, beschreibung: Beschreibung): Geraet {
  const angaben = quelle as unknown as Record<string, unknown>;
  const eingaben = beschreibung.eingaben(angaben);
  const roh = (feld: string) => {
    const wert = angaben[feld];
    return wert == null || wert === "" ? eingaben.find((e) => e.f === feld)?.std : wert;
  };
  return {
    id: quelle.id,
    quelle,
    text: (feld) => String(roh(feld) ?? "").trim(),
    zahl: (feld) => {
      const wert = Number(roh(feld) ?? NaN);
      return Number.isFinite(wert) ? wert : undefined;
    },
  };
}

// Messwerte als Zeilen für Anzeige und Aufzeichnung, in der Reihenfolge der Beschreibung.
function zeilen(beschreibung: Beschreibung, werte: Record<string, Wert | undefined>): Anzeigezeile[] {
  return Object.entries(beschreibung.messpunkte).flatMap(([schluessel, punkt]) => {
    const roh = werte[schluessel];
    const wert = roh == null ? undefined : punkt.zeige ? punkt.zeige(roh) : roh;
    if (wert == null) return [];
    return [{ label: punkt.name, value: wert, unit: punkt.einheit ?? "" }];
  });
}

// Ein Gerät lesen. Wirft, wenn es nicht antwortet.
export async function leseBaustein(quelle: SourceConfig): Promise<Anzeigezeile[]> {
  const { beschreibung, anbindung } = bausteinVon(quelle);
  try {
    const werte = await anbindung.lies(geraetZu(quelle, beschreibung));
    staende.set(quelle.id, { ok: true, werte });
    return zeilen(beschreibung, werte);
  } catch (e) {
    staende.set(quelle.id, { ok: false, fehler: meldungVon(e), werte: {} });
    throw e;
  }
}

// Werte für die Testabfrage im Formular. Die Quelle ist noch nicht gespeichert, daher bleibt der Stand unberührt.
export async function testeBaustein(quelle: SourceConfig): Promise<Record<string, Wert>> {
  const { beschreibung, anbindung } = bausteinVon(quelle);
  const werte = await anbindung.lies({ ...geraetZu(quelle, beschreibung), nurTest: true });
  return Object.fromEntries(
    zeilen(beschreibung, werte).map((z) => [
      z.label,
      z.unit ? `${z.value.toLocaleString("de-DE")} ${z.unit}` : z.value,
    ]),
  );
}

// Letzter Stand einer Quelle. undefined, solange noch nichts gelesen ist.
export const bausteinStand = (quellenId: string): Stand | undefined => staende.get(quellenId);

// Einen Befehl ausführen. Nur was die Beschreibung nennt, Zahlen innerhalb ihrer Grenzen. Wirft bei Misserfolg.
export async function schalteBaustein(quelle: SourceConfig, befehl: string, wert: unknown): Promise<void> {
  const { beschreibung, anbindung } = bausteinVon(quelle);
  const angabe =
    beschreibung.befehle && Object.hasOwn(beschreibung.befehle, befehl) ? beschreibung.befehle[befehl] : undefined;
  if (!angabe || !anbindung.schalte) throw new Error("Diesen Befehl gibt es nicht.");
  let soll: Wert;
  if (angabe.art === "schalter") {
    if (typeof wert !== "boolean") throw new Error("Erwartet wird ein oder aus.");
    soll = wert;
  } else if (angabe.art === "auswahl") {
    if (!angabe.optionen?.some(([option]) => option === wert)) throw new Error("Dieser Wert steht nicht zur Wahl.");
    soll = String(wert);
  } else {
    if (typeof wert !== "number" || !Number.isFinite(wert)) throw new Error("Erwartet wird eine Zahl.");
    soll = Math.max(angabe.min ?? -Infinity, Math.min(angabe.max ?? Infinity, wert));
  }
  await anbindung.schalte(geraetZu(quelle, beschreibung), befehl, soll);
  // Bis zum nächsten Lesen gilt der neue Wert, sonst springt die Anzeige kurz zurück.
  const stand = staende.get(quelle.id);
  if (stand?.ok) stand.werte = { ...stand.werte, [angabe.punkt]: soll };
}
