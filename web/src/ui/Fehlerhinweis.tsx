// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Fehler verständlich zeigen: was los ist, was hilft, und die technische Meldung nur auf Wunsch.

import type { ReactNode } from "react";
import { Hinweisbox } from "./Bausteine";

// Wie der Server einen Fehler erklärt (server/src/fehlertexte.ts).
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

export function Fehlerhinweis({ f, children }: { f: Erklaerung; children?: ReactNode }) {
  return (
    <Hinweisbox art="fehler">
      <p className="fe-text">
        <b>{f.text}</b>
      </p>
      {f.tun && <p className="fe-text">{f.tun}</p>}
      {children && <p className="fe-text">{children}</p>}
      {f.technisch && f.technisch !== f.text && (
        <details className="fe-technik">
          <summary>Meldung im Original</summary>
          <code>{f.technisch}</code>
        </details>
      )}
    </Hinweisbox>
  );
}
