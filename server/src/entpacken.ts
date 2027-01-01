// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Entpackt ein FLUX-Paket (ZIP) in einen leeren Ordner. Bewusst klein: Es kann nur,
// was diese Pakete brauchen, und bricht bei allem anderen ab, statt zu raten.

import fs from "node:fs";
import path from "node:path";
import { crc32, createInflateRaw } from "node:zlib";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const MAX_DATEIEN = 60_000,
  MAX_GROESSE = 1_500_000_000;

const kaputt = (warum: string) => new Error(`Das Paket ist beschädigt oder kein FLUX-Paket (${warum}).`);

// Programmpaket entpacken. Einträge, die aus dem Zielordner hinausführen, werden abgelehnt.
export async function entpacke(
  zip: string,
  ziel: string,
  fortschritt: (anteil: number) => void = () => {},
): Promise<void> {
  const archiv = await fs.promises.open(zip, "r");
  try {
    const { size } = await archiv.stat();
    const lies = async (pos: number, n: number) => {
      const b = Buffer.alloc(n);
      const { bytesRead } = await archiv.read(b, 0, n, pos);
      if (pos < 0 || bytesRead !== n) throw kaputt("Ende erreicht");
      return b;
    };

    // Verzeichnis am Dateiende suchen
    if (size < 22) throw kaputt("zu klein");
    const suchlaenge = Math.min(size, 65_557);
    const schluss = await lies(size - suchlaenge, suchlaenge);
    let ende = suchlaenge - 22;
    while (ende >= 0 && schluss.readUInt32LE(ende) !== 0x06054b50) ende--;
    if (ende < 0) throw kaputt("keine ZIP-Datei");
    const anzahl = schluss.readUInt16LE(ende + 10);
    const laenge = schluss.readUInt32LE(ende + 12);
    const start = schluss.readUInt32LE(ende + 16);
    if (anzahl === 0xffff || start === 0xffffffff || anzahl > MAX_DATEIEN || start + laenge > size) {
      throw kaputt("Verzeichnis");
    }
    const puffer = await lies(start, laenge);
    const wurzel = path.resolve(ziel);
    const dateien: Array<{
      nach: string;
      art: number;
      crc: number;
      gepackt: number;
      gross: number;
      pos: number;
      modus: number;
    }> = [];

    let summe = 0;
    for (let i = 0, stelle = 0; i < anzahl; i++) {
      if (stelle + 46 > puffer.length || puffer.readUInt32LE(stelle) !== 0x02014b50) throw kaputt("Verzeichnis");
      const namenslaenge = puffer.readUInt16LE(stelle + 28);
      const zusatzlaenge = puffer.readUInt16LE(stelle + 30);
      const kommentarlaenge = puffer.readUInt16LE(stelle + 32);
      const name = puffer.toString("utf8", stelle + 46, stelle + 46 + namenslaenge);
      const rechte = puffer.readUInt32LE(stelle + 38) >>> 16;
      const art = puffer.readUInt16LE(stelle + 10);
      const eintrag = {
        crc: puffer.readUInt32LE(stelle + 16),
        gepackt: puffer.readUInt32LE(stelle + 20),
        gross: puffer.readUInt32LE(stelle + 24),
        pos: puffer.readUInt32LE(stelle + 42),
      };

      const verschluesselt = puffer.readUInt16LE(stelle + 8) & 1;
      stelle += 46 + namenslaenge + zusatzlaenge + kommentarlaenge;
      if (name.endsWith("/") || name.startsWith("__MACOSX/")) continue;
      // Kein Eintrag darf aus dem Zielordner hinausführen, auch nicht über Verweise.
      const nach = path.resolve(wurzel, name);
      if (
        /[\\\0]/.test(name) ||
        path.isAbsolute(name) ||
        name.split("/").includes("..") ||
        !nach.startsWith(wurzel + path.sep)
      ) {
        throw kaputt("unzulässiger Pfad");
      }

      if ((rechte & 0o170000) === 0o120000) throw kaputt("Verweis");
      if ((art !== 0 && art !== 8) || verschluesselt) throw kaputt("Packart");
      if ((summe += eintrag.gross) > MAX_GROESSE) throw kaputt("zu groß");
      dateien.push({ nach, art, ...eintrag, modus: rechte & 0o111 ? 0o755 : 0o644 });
    }

    let fertig = 0;
    for (const datei of dateien) {
      const kopf = await lies(datei.pos, 30);
      if (kopf.readUInt32LE(0) !== 0x04034b50) throw kaputt("Eintrag");
      const datenanfang = datei.pos + 30 + kopf.readUInt16LE(26) + kopf.readUInt16LE(28);
      fs.mkdirSync(path.dirname(datei.nach), { recursive: true });
      if (datei.gross === 0) {
        fs.writeFileSync(datei.nach, "", { mode: datei.modus, flag: "wx" });
        continue;
      }
      if (datenanfang + datei.gepackt > size) throw kaputt("Eintrag");
      let crc = 0,
        gelesen = 0;
      const pruefe = new Transform({
        transform(b, _k, weiter) {
          gelesen += b.length;
          if (gelesen > datei.gross) return weiter(kaputt("Größe"));
          crc = crc32(b, crc);
          weiter(null, b);
        },
      });

      const quelle = fs.createReadStream(zip, { start: datenanfang, end: datenanfang + datei.gepackt - 1 });
      const aus = fs.createWriteStream(datei.nach, { mode: datei.modus, flags: "wx" });
      if (datei.art === 8) {
        await pipeline(quelle, createInflateRaw(), pruefe, aus);
      } else {
        await pipeline(quelle, pruefe, aus);
      }

      if (gelesen !== datei.gross || crc !== datei.crc) throw kaputt("Prüfsumme");
      fertig += datei.gross;
      fortschritt(summe ? fertig / summe : 1);
    }
  } finally {
    await archiv.close();
  }
}
