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
  const h = await fs.promises.open(zip, "r");
  try {
    const { size } = await h.stat();
    const lies = async (pos: number, n: number) => {
      const b = Buffer.alloc(n);
      const { bytesRead } = await h.read(b, 0, n, pos);
      if (pos < 0 || bytesRead !== n) throw kaputt("Ende erreicht");
      return b;
    };

    // Verzeichnis am Dateiende suchen
    if (size < 22) throw kaputt("zu klein");
    const n = Math.min(size, 65_557);
    const schluss = await lies(size - n, n);
    let e = n - 22;
    while (e >= 0 && schluss.readUInt32LE(e) !== 0x06054b50) e--;
    if (e < 0) throw kaputt("keine ZIP-Datei");
    const anzahl = schluss.readUInt16LE(e + 10);
    const laenge = schluss.readUInt32LE(e + 12);
    const start = schluss.readUInt32LE(e + 16);
    if (anzahl === 0xffff || start === 0xffffffff || anzahl > MAX_DATEIEN || start + laenge > size) {
      throw kaputt("Verzeichnis");
    }
    const v = await lies(start, laenge);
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
    for (let i = 0, p = 0; i < anzahl; i++) {
      if (p + 46 > v.length || v.readUInt32LE(p) !== 0x02014b50) throw kaputt("Verzeichnis");
      const nl = v.readUInt16LE(p + 28);
      const xl = v.readUInt16LE(p + 30);
      const kl = v.readUInt16LE(p + 32);
      const name = v.toString("utf8", p + 46, p + 46 + nl);
      const rechte = v.readUInt32LE(p + 38) >>> 16;
      const art = v.readUInt16LE(p + 10);
      const d = {
        crc: v.readUInt32LE(p + 16),
        gepackt: v.readUInt32LE(p + 20),
        gross: v.readUInt32LE(p + 24),
        pos: v.readUInt32LE(p + 42),
      };

      const verschluesselt = v.readUInt16LE(p + 8) & 1;
      p += 46 + nl + xl + kl;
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
      if ((summe += d.gross) > MAX_GROESSE) throw kaputt("zu groß");
      dateien.push({ nach, art, ...d, modus: rechte & 0o111 ? 0o755 : 0o644 });
    }

    let fertig = 0;
    for (const d of dateien) {
      const kopf = await lies(d.pos, 30);
      if (kopf.readUInt32LE(0) !== 0x04034b50) throw kaputt("Eintrag");
      const ab = d.pos + 30 + kopf.readUInt16LE(26) + kopf.readUInt16LE(28);
      fs.mkdirSync(path.dirname(d.nach), { recursive: true });
      if (d.gross === 0) {
        fs.writeFileSync(d.nach, "", { mode: d.modus, flag: "wx" });
        continue;
      }
      if (ab + d.gepackt > size) throw kaputt("Eintrag");
      let crc = 0,
        da = 0;
      const pruefe = new Transform({
        transform(b, _k, weiter) {
          da += b.length;
          if (da > d.gross) return weiter(kaputt("Größe"));
          crc = crc32(b, crc);
          weiter(null, b);
        },
      });

      const quelle = fs.createReadStream(zip, { start: ab, end: ab + d.gepackt - 1 });
      const aus = fs.createWriteStream(d.nach, { mode: d.modus, flags: "wx" });
      if (d.art === 8) {
        await pipeline(quelle, createInflateRaw(), pruefe, aus);
      } else {
        await pipeline(quelle, pruefe, aus);
      }

      if (da !== d.gross || crc !== d.crc) throw kaputt("Prüfsumme");
      fertig += d.gross;
      fortschritt(summe ? fertig / summe : 1);
    }
  } finally {
    await h.close();
  }
}
