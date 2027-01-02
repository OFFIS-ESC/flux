// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Macht die Ausstattung des Hauses (ausstattung.ts) auf allen Seiten verfügbar.

import { createContext, useContext, type ReactNode } from "react";
import type { Ausstattung } from "./ausstattung";

const Kontext = createContext<Ausstattung | null>(null);

// Stellt die Ausstattung allen Seiten darunter bereit.
export const AusstattungGeber = ({ a, children }: { a: Ausstattung; children: ReactNode }) => (
  <Kontext.Provider value={a}>{children}</Kontext.Provider>
);

// Ausstattung des Hauses. Wirft außerhalb von AusstattungGeber.
export const useAusstattung = (): Ausstattung => {
  const a = useContext(Kontext);
  if (!a) throw new Error("Ausstattung fehlt");
  return a;
};
