// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Übergabe zwischen den Ersten Schritten und anderen Seiten: welche Ansicht beim Öffnen erscheint.

import { darfSeite } from "../rahmen/rechte";

// Von anderen Seiten direkt zur Vorschau der Liveansicht in den Ersten Schritten.
let ansicht = false,
  weiter = false;

// Soll gleich die Vorschau erscheinen? Die Antwort gilt nur einmal.
export const nimmAnsicht = (): boolean => {
  const x = ansicht;
  ansicht = false;
  return x;
};

// Verweis auf die Vorschau.
export const AnsichtLink = () =>
  darfSeite("einrichtung") ? (
    <p>
      Wie das Bild mit anderen Heizungen aussieht, probierst du in den{" "}
      <a
        href="#/einrichtung"
        onClick={() => {
          ansicht = true;
        }}
      >
        Ersten Schritten
      </a>{" "}
      bei „Heizung“ aus.
    </p>
  ) : null;

// Nach den Ersten Schritten geht es unter „Gebäude & Anlagen“ dort weiter, wo noch etwas fehlt.
export const merkeWeiter = (): void => {
  weiter = true;
};

// Kommt der Nutzer gerade aus den Ersten Schritten? Die Antwort gilt nur einmal.
export const nimmWeiter = (): boolean => {
  const x = weiter;
  weiter = false;
  return x;
};
