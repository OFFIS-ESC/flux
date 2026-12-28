// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Das Gebäude selbst: Standort, Bauart und Größe. Steht in der Abfrage, auf der Übersicht und im Einrichtungsassistenten.

import { useEffect, useState } from "react";
import { AufbautenKarte } from "./AnlageHuelle";
import { Angaben } from "./AnlageTeile";
import type { AnlageStand } from "./anlageStand";
import { GEBAEUDE, wertText, type Anlage } from "./anlage/modell";
import { StandortBlock } from "./StandortBlock";
import { Hinweisbox, Karte, Klappzeile, type Rueckmeldung } from "./ui/Bausteine";

const INFO = <p>Alles hier ist freiwillig. FLUX schätzt damit, wie viel Wärme das Haus und jeder Raum braucht, zu sehen auf der Seite Heizlast.</p>;
// Sind Außenflächen erfasst, ergeben sich die Fensterflächen aus den Räumen.
const liste = (a: Anlage) => (a.teile.some((t) => t.flaechen?.length) ? GEBAEUDE.filter((f) => !f.k.startsWith("fenster_")) : GEBAEUDE);
const Felder = ({ s, a }: { s: AnlageStand; a: Anlage }) => <Angaben liste={liste(a)} werte={a.gebaeude} onChange={(gebaeude) => s.setze((x) => ({ ...x, gebaeude }))} />;
export const HausSchritt = ({ s, a, melde }: { s: AnlageStand; a: Anlage; melde: (m: Rueckmeldung) => void }) => <><StandortBlock melde={melde} /><Karte titel="Dein Haus" info={INFO}><Felder s={s} a={a} /></Karte><AufbautenKarte s={s} a={a} /></>;
export function HausUebersicht({ s, a, melde }: { s: AnlageStand; a: Anlage; melde: (m: Rueckmeldung) => void }) {
  const alle = liste(a), da = alle.filter((f) => a.gebaeude[f.k] != null && a.gebaeude[f.k] !== "?"), kurz = da.slice(0, 4).map((f) => (f.typ === "wahl" ? wertText(f, a.gebaeude[f.k]) : `${f.l} ${wertText(f, a.gebaeude[f.k])}`)).join(", ");
  return <><Karte titel="Gebäude" zusatz={`${da.length} von ${alle.length} Angaben`} info={INFO}><Klappzeile name="Dein Haus" neben={kurz || "noch keine Angaben"}><Felder s={s} a={a} /></Klappzeile></Karte><StandortBlock melde={melde} /><AufbautenKarte s={s} a={a} /></>;
}
// Für Seiten, die den Standort brauchen, ihn aber nicht selbst erfassen.
export function StandortFehlt({ wofuer }: { wofuer: string }) {
  const [fehlt, setFehlt] = useState(false); useEffect(() => { fetch("api/pvanlagen/standort").then((r) => r.json()).then((j) => setFehlt(j.ok !== false && !j.standort)).catch(() => {}); }, []);
  return fehlt ? <Hinweisbox>Für {wofuer} fehlt der Standort. Trage ihn unter <a href="#/anlage">Gebäude & Anlagen</a> ein.</Hinweisbox> : null;
}
