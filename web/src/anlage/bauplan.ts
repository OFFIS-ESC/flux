// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Bauplan für den Grundriss einlesen: Foto, Scan oder PDF. Verkleinert wird im Browser, das Bild liegt danach nur auf
// dem eigenen Server.
import { sende } from "../rahmen/server";

const MAX = 2600; // Pixel an der langen Seite, das reicht für Maßketten

export interface GelesenerPlan {
  daten: string;
  v: number;
} // v: Höhe durch Breite

function alsBild(quelle: CanvasImageSource, breite: number, hoehe: number): GelesenerPlan {
  const faktor = Math.min(1, MAX / Math.max(breite, hoehe));
  const leinwand = document.createElement("canvas");
  leinwand.width = Math.round(breite * faktor);
  leinwand.height = Math.round(hoehe * faktor);
  const stift = leinwand.getContext("2d")!;
  stift.fillStyle = "#fff";
  stift.fillRect(0, 0, leinwand.width, leinwand.height);
  stift.drawImage(quelle, 0, 0, leinwand.width, leinwand.height);
  return { daten: leinwand.toDataURL("image/jpeg", 0.85).split(",")[1], v: leinwand.height / leinwand.width };
}

// Das Lesen von PDF-Dateien wird erst geladen, wenn jemand eine auswählt.
async function ladePdf(datei: File) {
  const [pdf, arbeiter, fax, jpeg2000] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
    import("pdfjs-dist/wasm/jbig2.wasm?url"),
    import("pdfjs-dist/wasm/openjpeg.wasm?url"),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = arbeiter.default;
  // Scanner speichern Pläne oft als Fax (CCITT, JBIG2) oder JPEG 2000. PDF.js holt sich die Leser dafür einzeln nach,
  // ohne sie bliebe ein solcher Scan weiß.
  const bildleser: Record<string, string> = { "jbig2.wasm": fax.default, "openjpeg.wasm": jpeg2000.default };
  class Bildleser {
    async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
      const adresse = bildleser[filename];
      if (!adresse) throw new Error(`${filename} ist nicht dabei.`);
      const antwort = await fetch(adresse);
      if (!antwort.ok) throw new Error(`${filename} ließ sich nicht laden.`);
      return new Uint8Array(await antwort.arrayBuffer());
    }
  }
  return pdf.getDocument({ data: new Uint8Array(await datei.arrayBuffer()), BinaryDataFactory: Bildleser }).promise;
}

// Ist die gewählte Datei ein PDF?
export const istPdf = (f: File): boolean => f.type === "application/pdf" || /\.pdf$/i.test(f.name);

// Bei mehreren Seiten entscheidet der Nutzer über `frage`, welche es ist.
export async function liesBauplan(
  datei: File,
  frage: (seiten: number) => number | null,
): Promise<GelesenerPlan | null> {
  if (istPdf(datei)) {
    const dokument = await ladePdf(datei);
    try {
      const seitennummer = dokument.numPages > 1 ? frage(dokument.numPages) : 1;
      if (!seitennummer) return null;
      const seite = await dokument.getPage(Math.min(dokument.numPages, Math.max(1, seitennummer)));
      const roh = seite.getViewport({ scale: 1 });
      const ausschnitt = seite.getViewport({ scale: MAX / Math.max(roh.width, roh.height) });
      const leinwand = document.createElement("canvas");
      leinwand.width = Math.round(ausschnitt.width);
      leinwand.height = Math.round(ausschnitt.height);
      await seite.render({ canvas: leinwand, viewport: ausschnitt }).promise;
      return alsBild(leinwand, leinwand.width, leinwand.height);
    } finally {
      void dokument.loadingTask.destroy();
    }
  }

  const url = URL.createObjectURL(datei);
  try {
    const i = new Image();
    i.src = url;
    await i.decode();
    return alsBild(i, i.naturalWidth, i.naturalHeight);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Hintergrundbild eines Geschosses speichern.
export const speichereBauplan = (geschoss: string, daten: string): Promise<{ ok: boolean; error?: string }> =>
  sende(`api/anlage/bauplan/${geschoss}`, { daten });

// Hintergrundbild eines Geschosses löschen.
export const entferneBauplan = (geschoss: string): Promise<{ ok: boolean; error?: string }> =>
  sende(`api/anlage/bauplan/${geschoss}/entfernen`, {});
