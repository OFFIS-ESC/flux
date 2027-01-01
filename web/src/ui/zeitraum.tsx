// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gemeinsame Zeitraumauswahl für Auswertungen: Heizsaison, Monat, Woche, Tag
// oder frei. Alle Datumsangaben in Ortszeit (nicht UTC, sonst Vortag kurz nach
// Mitternacht).

import { useMemo, useState, type ReactNode } from "react";
import { DateNav } from "../DateNav";
import { MonthNav } from "../MonthNav";
import { Blaettern, Umschalter } from "./Bausteine";

export type Modus = "saison" | "jahr" | "monat" | "woche" | "tag" | "frei";

const NAMEN: Record<Modus, string> = {
  saison: "Heizsaison",
  jahr: "Jahr",
  monat: "Monat",
  woche: "Woche",
  tag: "Tag",
  frei: "Frei",
};

// Datum in Ortszeit als JJJJ-MM-TT.
export function isoLokal(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Tage zu einem Datum addieren, auch negative.
export function plusTage(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return isoLokal(d);
}

// Tag und Monat, etwa „1.2.“.
export function kurz(iso: string): string {
  return `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.`;
}

const montag = (iso: string) => plusTage(iso, -((new Date(`${iso}T12:00:00`).getDay() + 6) % 7));

const saisonAktuell = () => {
  const d = new Date();
  return d.getMonth() >= 9 ? d.getFullYear() : d.getFullYear() - 1;
};

// Zwei Datumsfelder für einen freien Zeitraum.
export function VonBis({
  von,
  bis,
  onVon,
  onBis,
}: {
  von: string;
  bis: string;
  onVon: (v: string) => void;
  onBis: (v: string) => void;
}) {
  const heute = isoLokal();
  return (
    <span className="ui-frei">
      <input
        type="date"
        aria-label="Von"
        value={von}
        max={heute}
        onChange={(e) => e.target.value && onVon(e.target.value)}
      />
      <span>bis</span>
      <input
        type="date"
        aria-label="Bis"
        value={bis}
        max={heute}
        onChange={(e) => e.target.value && onBis(e.target.value)}
      />
    </span>
  );
}

// Zeitraum samt Auswahl für die Seite. `modi` legt fest, was zur Wahl steht.
export function useZeitraum(
  modi: Modus[],
  start: Modus,
): { modus: Modus; von: string; bis: string; monat: string; tag: string; wahl: ReactNode } {
  const heute = isoLokal();
  const [modus, setModus] = useState<Modus>(start);
  const [saison, setSaison] = useState(saisonAktuell);
  const [jahr, setJahr] = useState(() => new Date().getFullYear());
  const [monat, setMonat] = useState(heute.slice(0, 7));
  const [woche, setWoche] = useState(() => montag(isoLokal()));
  const [tag, setTag] = useState(heute);
  const [freiVon, setFreiVon] = useState(heute);
  const [freiBis, setFreiBis] = useState(heute);

  let von = tag;
  let bis = tag;
  if (modus === "saison") {
    // Laufende Saison endet heute, damit keine leeren Zukunftstage zählen.
    von = `${saison}-10-01`;
    const ende = `${saison + 1}-04-30`;
    bis = ende > heute ? heute : ende;
  } else if (modus === "jahr") {
    von = `${jahr}-01-01`;
    bis = `${jahr}-12-31`;
  } else if (modus === "monat") {
    const [y, m] = monat.split("-").map(Number);
    von = `${monat}-01`;
    bis = `${monat}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
  } else if (modus === "woche") {
    von = woche;
    bis = plusTage(woche, 6);
  } else if (modus === "frei") {
    von = freiVon <= freiBis ? freiVon : freiBis;
    bis = freiVon <= freiBis ? freiBis : freiVon;
  }

  const wahl = (
    <div className="ui-zeitraum">
      {modi.length > 1 && (
        <Umschalter
          label="Zeitraum"
          optionen={modi.map((m) => ({ v: m, l: NAMEN[m] }))}
          wert={modus}
          onChange={setModus}
        />
      )}
      {modus === "saison" && (
        <Blaettern
          text={`Winter ${saison}/${String((saison + 1) % 100).padStart(2, "0")}`}
          zurueck={() => setSaison(saison - 1)}
          vor={saison < saisonAktuell() ? () => setSaison(saison + 1) : undefined}
          zurueckText="Vorherige Heizsaison"
          vorText="Nächste Heizsaison"
        />
      )}
      {modus === "jahr" && (
        <Blaettern
          text={String(jahr)}
          zurueck={() => setJahr(jahr - 1)}
          vor={jahr < new Date().getFullYear() ? () => setJahr(jahr + 1) : undefined}
          zurueckText="Vorheriges Jahr"
          vorText="Nächstes Jahr"
        />
      )}
      {modus === "monat" && <MonthNav value={monat} onChange={setMonat} />}
      {modus === "woche" && (
        <Blaettern
          text={`${kurz(woche)} bis ${kurz(plusTage(woche, 6))}`}
          zurueck={() => setWoche(plusTage(woche, -7))}
          vor={plusTage(woche, 7) <= heute ? () => setWoche(plusTage(woche, 7)) : undefined}
          zurueckText="Vorherige Woche"
          vorText="Nächste Woche"
          eingabe={{
            type: "date",
            value: woche,
            max: heute,
            label: "Woche wählen",
            onChange: (v) => setWoche(montag(v)),
          }}
        />
      )}
      {modus === "tag" && <DateNav value={tag} onChange={setTag} />}
      {modus === "frei" && <VonBis von={freiVon} bis={freiBis} onVon={setFreiVon} onBis={setFreiBis} />}
    </div>
  );

  return { modus, von, bis, monat, tag, wahl };
}

// Gleitendes Zeitfenster für Messwertverläufe: Kalendertag oder die letzten n Tage.
type Spanne = "tag" | "1" | "2" | "4" | "7";

const SPANNEN: Array<{ v: Spanne; l: string }> = [
  { v: "tag", l: "Tag" },
  { v: "1", l: "24 h" },
  { v: "2", l: "2 Tage" },
  { v: "4", l: "4 Tage" },
  { v: "7", l: "Woche" },
];

// Zeitpunkt in Ortszeit, wie er in der Datenbank steht.
export function isoZeit(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${isoLokal(d)}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// Wie useZeitraum, für Verläufe mit Uhrzeit.
export function useSpanne(): { von: Date; bis: Date; wahl: ReactNode } {
  const [spanne, setSpanne] = useState<Spanne>("tag");
  const [offset, setOffset] = useState(0);
  const { von, bis } = useMemo(() => {
    const jetzt = new Date();
    if (spanne === "tag") {
      const a = new Date(jetzt);
      a.setHours(0, 0, 0, 0);
      a.setDate(a.getDate() + offset);
      const z = new Date(a);
      z.setDate(z.getDate() + 1);
      return { von: a, bis: z };
    }

    const dauer = Number(spanne) * 86400000;
    const datum = new Date(jetzt.getTime() + offset * dauer);
    return { von: new Date(datum.getTime() - dauer), bis: datum };
  }, [spanne, offset]);

  const text =
    spanne === "tag"
      ? von.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" })
      : `${kurz(isoLokal(von))} bis ${kurz(isoLokal(bis))}`;

  const wahl = (
    <span className="ui-zeitraum">
      <Umschalter
        label="Zeitspanne"
        optionen={SPANNEN}
        wert={spanne}
        onChange={(s) => {
          setSpanne(s);
          setOffset(0);
        }}
      />
      <Blaettern
        text={text}
        zurueckText="Früher"
        vorText="Später"
        zurueck={() => setOffset(offset - 1)}
        vor={offset < 0 ? () => setOffset(offset + 1) : undefined}
      />
    </span>
  );

  return { von, bis, wahl };
}
