// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Übersicht der API-Endpunkte. Lesende sind anklickbar, ändernde nur aufgeführt,
// damit kein versehentlicher Aufruf etwas verändert.

import { createContext, useContext, useState } from "react";
import { Hinweisbox, Seite, Umschalter } from "../ui/Bausteine";
import { TextFeld } from "../ui/Formular";
import { AENDERNDE_ADRESSEN, type AenderndeAdresse } from "./apiAendern";
import { LESENDE_ADRESSEN, type LesendeAdresse } from "./apiLesen";

// Beispielpfad mit dem heutigen Datum anstelle der Platzhalter.
function beispiel(pfad: string): string {
  const jetzt = new Date();
  const zweistellig = (n: number) => String(n).padStart(2, "0");
  const jahr = String(jetzt.getFullYear());
  const monat = `${jahr}-${zweistellig(jetzt.getMonth() + 1)}`;
  return pfad
    .replaceAll("{tag}", `${monat}-${zweistellig(jetzt.getDate())}`)
    .replaceAll("{monat}", monat)
    .replaceAll("{jahr}", jahr);
}

const Filter = createContext<{ art: "lesen" | "aendern"; suche: string }>({ art: "lesen", suche: "" });
const passt = (suche: string, ...t: string[]) => t.join(" ").toLowerCase().includes(suche);

function ApiGroup({ title, note, eps }: { title: string; note?: string; eps: LesendeAdresse[] }) {
  const { art, suche } = useContext(Filter);
  const treffer = eps.filter((e) => passt(suche, title, e.path, e.desc));
  if (art !== "lesen" || !treffer.length) return null;
  return (
    <details className="ui-karte ui-klapp" key={String(!!suche)} open={!!suche}>
      <summary>{title}</summary>
      {note && <p className="ui-neben">{note}</p>}
      {treffer.map((e) => (
        <div key={e.path} className="ap-zeile">
          <a href={beispiel(e.sample ?? e.path)} target="_blank" rel="noopener noreferrer">
            <code>{e.path}</code>
          </a>
          {e.params && <code className="ui-neben">?{e.params}</code>}
          <div className="ui-neben">{e.desc}</div>
        </div>
      ))}
    </details>
  );
}

function WriteGroup({ title, eps }: { title: string; eps: AenderndeAdresse[] }) {
  const { art, suche } = useContext(Filter);
  const treffer = eps.filter((e) => passt(suche, title, e.path, e.desc));
  if (art !== "aendern" || !treffer.length) return null;
  return (
    <details className="ui-karte ui-klapp" key={String(!!suche)} open={!!suche}>
      <summary>{title}</summary>
      {treffer.map((e) => (
        <div key={e.method + e.path} className="ap-zeile">
          <code>
            <strong>{e.method}</strong> {e.path}
          </code>
          <div className="ui-neben">{e.desc}</div>
        </div>
      ))}
    </details>
  );
}

export function HilfeApiPage() {
  const [art, setArt] = useState<"lesen" | "aendern">("lesen");
  const [text, setText] = useState("");
  return (
    <Seite
      titel="API-Endpunkte"
      info={
        <p>
          Über diese Adressen können andere Programme Werte aus FLUX lesen oder etwas auslösen. Die Antworten sind JSON.
          Ein Klick auf einen lesenden Endpunkt öffnet ihn in einem neuen Tab, Parameter kannst du dort in der
          Adresszeile ändern.
        </p>
      }
    >
      <Umschalter
        label="Art"
        optionen={[
          { v: "lesen", l: "Lesen" },
          { v: "aendern", l: "Ändern" },
        ]}
        wert={art}
        onChange={setArt}
      />
      <TextFeld label="Suche" wert={text} platzhalter="zum Beispiel pv oder speicher" onChange={setText} />
      {art === "aendern" && (
        <Hinweisbox>
          Diese Aufrufe speichern, schalten oder löschen etwas. Ohne Passwort kann das jedes Gerät im Heimnetz. Mit
          eingeschaltetem Zugriffsschutz brauchen Programme dafür einen Schlüssel mit dem Recht „Lesen und schalten“
          oder „Alles, auch Einstellungen ändern“.
        </Hinweisbox>
      )}
      <Filter.Provider value={{ art, suche: text.trim().toLowerCase() }}>
        {LESENDE_ADRESSEN.map((gruppe) => (
          <ApiGroup key={gruppe.titel} title={gruppe.titel} note={gruppe.hinweis} eps={gruppe.adressen} />
        ))}
        {AENDERNDE_ADRESSEN.map((gruppe) => (
          <WriteGroup key={gruppe.titel} title={gruppe.titel} eps={gruppe.adressen} />
        ))}
      </Filter.Provider>
    </Seite>
  );
}
