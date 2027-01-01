// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Prüft die Unterschrift eines Update-Pakets. Sie steht im Kommentar der ZIP-Datei und
// gilt für den gesamten übrigen Inhalt samt Versionsnummer. Unterschrieben wird mit
// signieren.mjs bei der Veröffentlichung.

import { createHash, createPublicKey, verify } from "node:crypto";
import fs from "node:fs";
import { SCHLUESSEL } from "./signaturSchluessel.js";

// Das Paket trägt keine Unterschrift.
export class OhneSignatur extends Error {}
const MUSTER = /^FLUX-SIGNATUR (v\d{1,6}) ([A-Za-z0-9+/]{86}==)$/;
// Ist ein öffentlicher Schlüssel hinterlegt? Dann werden nur unterschriebene Pakete eingespielt.
export const signaturNoetig = (schluessel = SCHLUESSEL) => schluessel.length > 0;

// Liefert die unterschriebene Version oder bricht mit einer verständlichen Meldung ab.
export async function pruefeSignatur(datei: string, schluessel = SCHLUESSEL): Promise<string> {
  const h = await fs.promises.open(datei, "r");
  try {
    const { size } = await h.stat();
    const n = Math.min(size, 22 + 200);
    const ende = Buffer.alloc(n);
    await h.read(ende, 0, n, size - n);
    // Der Kommentar muss genau bis zum Dateiende reichen und genau so aussehen.
    let kommentar = 0;
    for (let k = 1; k <= n - 22; k++) {
      if (ende.readUInt32LE(n - k - 22) === 0x06054b50 && ende.readUInt16LE(n - k - 2) === k) {
        kommentar = k;
        break;
      }
    }

    const t = kommentar ? MUSTER.exec(ende.toString("latin1", n - kommentar)) : null;
    if (!t) throw new OhneSignatur("Das Paket ist nicht signiert.");
    const s = createHash("sha256"); // Inhalt so, wie er vor dem Unterschreiben war: ohne Kommentar
    for await (const b of fs.createReadStream(datei, { end: size - kommentar - 3 })) s.update(b as Buffer);
    s.update(Buffer.alloc(2));
    const nachricht = Buffer.from(`FLUX-Paket\n${t[1]}\n${s.digest("hex")}`);
    const unterschrift = Buffer.from(t[2], "base64");
    if (
      !schluessel.some((k) =>
        verify(
          null,
          nachricht,
          createPublicKey({ key: Buffer.from(k, "base64"), format: "der", type: "spki" }),
          unterschrift,
        ),
      )
    ) {
      throw new Error("Die Signatur des Pakets ist ungültig. Es stammt nicht vom FLUX-Projekt oder wurde verändert.");
    }

    return t[1];
  } finally {
    await h.close();
  }
}

// Aufruf aus update-online.sh:  node dist/signatur.js PAKET VERSION
if (process.argv[1]?.endsWith("signatur.js") && process.argv[2]) {
  if (!signaturNoetig()) {
    console.log("Für diese Version ist noch kein Signaturschlüssel hinterlegt.");
  } else {
    pruefeSignatur(process.argv[2])
      .then((v) => {
        if (process.argv[3] && v !== process.argv[3]) {
          throw new Error(`Unterschrieben ist ${v} statt ${process.argv[3]}.`);
        }
        console.log("==> Signatur stimmt.");
      })
      .catch((e) => {
        console.error(e.message);
        process.exit(1);
      });
  }
}
