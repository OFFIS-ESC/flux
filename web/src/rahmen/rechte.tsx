// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was darf der angemeldete Nutzer? Die Oberfläche blendet danach nur aus oder sperrt. Verbindlich
// prüft der Server jede Anfrage (server/src/nutzer/rechte.ts).

import { useSyncExternalStore, type ReactNode } from "react";

export type Stufe = "ansehen" | "bedienen" | "verwalten";
export type Extra = "kameras" | "zugang" | "standort";

export interface Ich {
  name: string;
  stufe: Stufe;
  extras: Extra[];
}

export const STUFEN: Record<Stufe, [string, string]> = {
  ansehen: ["Ansehen", "Werte und Auswertungen"],
  bedienen: ["Bedienen", "zusätzlich schalten, Wallbox, Warmwasser, Regeln starten"],
  verwalten: ["Verwalten", "alles, auch Quellen, Regeln, Nutzer und Updates"],
};

export const EXTRAS: Record<Extra, [string, string]> = {
  kameras: ["Kameras", "Bilder und Aufnahmen ansehen"],
  zugang: ["Türschloss und Alarmanlage", "je nach Stufe ansehen oder bedienen"],
  standort: ["Standort des Autos", "aktuelle Position, Verlauf und Ladeorte"],
};

const RANG: Record<Stufe, number> = { ansehen: 0, bedienen: 1, verwalten: 2 };

let ich: Ich = { name: "", stufe: "verwalten", extras: ["kameras", "zugang", "standort"] };
const hoerer = new Set<() => void>();

// Angemeldeten Nutzer merken. Alle Seiten passen sich an.
export function setzeIch(n: Ich | null | undefined): void {
  if (!n?.stufe || JSON.stringify(n) === JSON.stringify(ich)) return;
  ich = n;
  hoerer.forEach((h) => h());
}

// Der angemeldete Nutzer.
export const useIch = (): Ich =>
  useSyncExternalStore(
    (h) => {
      hoerer.add(h);
      return () => {
        hoerer.delete(h);
      };
    },
    () => ich,
  );

// Reicht die Stufe, und ist der zusätzliche Bereich freigegeben?
export const darf = (stufe: Stufe, extra?: Extra, wer = ich): boolean =>
  RANG[wer.stufe] >= RANG[stufe] && (!extra || wer.stufe === "verwalten" || wer.extras.includes(extra));

// Seiten, die mehr als „Ansehen“ brauchen.
const VERWALTEN: [Stufe] = ["verwalten"];

const SEITEN: Record<string, [Stufe, Extra?]> = {
  energysharing: VERWALTEN,
  "wp-steuerung": ["bedienen"],
  "waermepumpe-steuerung": ["bedienen"],
  kameras: ["ansehen", "kameras"],
  ladeorte: ["ansehen", "standort"],
  zugangskontrolle: VERWALTEN,
  smgw: VERWALTEN,
  energiekosten: VERWALTEN,
  wassertarif: VERWALTEN,
  brennstofftarif: VERWALTEN,
  einrichtung: VERWALTEN,
  anlage: VERWALTEN,
  zaehler: VERWALTEN,
  quellen: VERWALTEN,
  senken: VERWALTEN,
  eebus: VERWALTEN,
  homeassistant: VERWALTEN,
  lastprofile: VERWALTEN,
  importexport: VERWALTEN,
  datenverwaltung: VERWALTEN,
  benachrichtigungen: VERWALTEN,
  zugriff: VERWALTEN,
  automatisierung: VERWALTEN,
  debug: VERWALTEN,
  "hilfe-api": VERWALTEN,
  "hilfe-konfiguration": VERWALTEN,
};

// Darf der Nutzer diese Seite sehen?
export const darfSeite = (id: string, wer = ich): boolean => {
  const s = SEITEN[id];
  return !s || darf(s[0], s[1], wer);
};

// Inhalt nur zeigen, oder zeigen und sperren.
export function Nur({ ab, extra, children }: { ab: Stufe; extra?: Extra; children: ReactNode }) {
  const n = useIch();
  return darf(ab, extra, n) ? <>{children}</> : null;
}

// Eingaben darin sind gesperrt, wenn die Stufe nicht reicht.
export function Sperre({ ab, children }: { ab: Stufe; children: ReactNode }) {
  const n = useIch();
  return (
    <fieldset className="ui-sperre" disabled={!darf(ab, undefined, n)}>
      {children}
    </fieldset>
  );
}

// Hinweis für Nutzer, die nur ansehen dürfen.
export function NurAnsehen() {
  const n = useIch();
  return darf("bedienen", undefined, n) ? null : (
    <p className="ui-info">Du kannst hier alles ansehen, aber nichts schalten.</p>
  );
}
