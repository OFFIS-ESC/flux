// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Fehler verständlich zeigen: was los ist, was hilft, und die technische Meldung nur auf Wunsch.

import type { ReactNode } from "react";
import { Hinweisbox } from "./Bausteine";

// Wie der Server einen Fehler erklärt (server/src/betrieb/fehlertexte.ts).
export interface Erklaerung {
  text: string;
  tun?: string;
  technisch?: string;
}

// Antwort einer fehlgeschlagenen Anfrage in diese Form bringen.
export const alsFehler = (r: any): Erklaerung => ({
  text: r?.error ?? "Das hat nicht geklappt.",
  tun: r?.tun,
  technisch: r?.technisch,
});

export function Fehlerhinweis({ erklaerung, children }: { erklaerung: Erklaerung; children?: ReactNode }) {
  return (
    <Hinweisbox art="fehler">
      <p className="fe-text">
        <b>{erklaerung.text}</b>
      </p>
      {erklaerung.tun && <p className="fe-text">{erklaerung.tun}</p>}
      {children && <p className="fe-text">{children}</p>}
      {erklaerung.technisch && erklaerung.technisch !== erklaerung.text && (
        <details className="fe-technik">
          <summary>Meldung im Original</summary>
          <code>{erklaerung.technisch}</code>
        </details>
      )}
    </Hinweisbox>
  );
}
