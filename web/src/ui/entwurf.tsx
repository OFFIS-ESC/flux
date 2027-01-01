// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Einstellungsseiten arbeiten mit einem Entwurf: Änderungen gelten erst nach
// „Speichern". Solange einer offen ist, fragt FLUX vor dem Verlassen nach.

import { useEffect } from "react";

let offen = 0;

// Bei offenen Änderungen nachfragen. false heißt: auf der Seite bleiben.
export const darfVerlassen = () =>
  offen === 0 || window.confirm("Es gibt nicht gespeicherte Änderungen. Seite trotzdem verlassen?");

// Leiste mit „Speichern“ und „Verwerfen“, solange ein Entwurf offen ist.
export function SpeicherLeiste({
  offen: zeigen,
  busy,
  onSpeichern,
  onVerwerfen,
}: {
  offen: boolean;
  busy: boolean;
  onSpeichern: () => void;
  onVerwerfen: () => void;
}) {
  useEffect(() => {
    if (!zeigen) return;
    offen++;
    const warne = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warne);
    return () => {
      offen--;
      window.removeEventListener("beforeunload", warne);
    };
  }, [zeigen]);

  if (!zeigen) return null;
  return (
    <div className="ui-speicherleiste">
      <span>Nicht gespeicherte Änderungen</span>
      <button type="button" className="ui-btn haupt" disabled={busy} onClick={onSpeichern}>
        Speichern
      </button>
      <button
        type="button"
        className="ui-btn"
        disabled={busy}
        onClick={() => {
          if (window.confirm("Alle nicht gespeicherten Änderungen verwerfen?")) onVerwerfen();
        }}
      >
        Verwerfen
      </button>
    </div>
  );
}
