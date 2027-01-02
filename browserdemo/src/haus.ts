// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Hintergrundprogramm der Demo: Hier läuft der vollständige Server von FLUX mit dem Beispielhaus.
import "./umgebung";
import { fluxLaeuft, frageFlux } from "./node/http";
import type { AnSeite, VonSeite } from "./nachrichten";

const abbrechen = new Map<number, () => void>();
const sende = (nachricht: AnSeite) => postMessage(nachricht);

// Der Browser verwaltet für ein Hintergrundprogramm keine Cookies, deshalb merkt sich die Demo die Anmeldung selbst.
const kekse = new Map<string, string>();
function merkeKeks(zeile: string): void {
  const [, name, wert] = /^([^=]+)=([^;]*)/.exec(zeile) ?? [];
  if (!name) return;
  if (wert && !/max-age=0/i.test(zeile)) kekse.set(name, wert);
  else kekse.delete(name);
}

async function beantworte({ id, methode, url, kopfzeilen, inhalt }: Extract<VonSeite, { art: "frage" }>) {
  await fluxLaeuft;
  const cookie = [...kekse].map(([name, wert]) => `${name}=${wert}`).join("; ");
  const brich = frageFlux(methode, url, { ...kopfzeilen, ...(cookie && { cookie }) }, new Uint8Array(inhalt), {
    kopf: (status, zeilen) => {
      if (zeilen["set-cookie"]) merkeKeks(zeilen["set-cookie"]);
      sende({ art: "kopf", id, status, kopfzeilen: zeilen });
    },
    teil: (daten) => sende({ art: "teil", id, daten }),
    ende: () => {
      abbrechen.delete(id);
      sende({ art: "ende", id });
    },
  });
  abbrechen.set(id, brich);
}

addEventListener("message", ({ data }: MessageEvent<VonSeite>) => {
  if (data.art === "frage") {
    void beantworte(data);
  } else {
    abbrechen.get(data.id)?.();
    abbrechen.delete(data.id);
  }
});

import("flux-server").then(
  () => fluxLaeuft.then(() => sende({ art: "bereit" })),
  (fehler) => sende({ art: "fehler", text: String(fehler?.stack ?? fehler) }),
);
