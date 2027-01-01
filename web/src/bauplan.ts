// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Bauplan für den Grundriss einlesen: Foto, Scan oder PDF. Verkleinert wird im Browser, das Bild liegt danach nur auf
// dem eigenen Server.
import { sende } from "./wpSteuerung";

const MAX = 2600; // Pixel an der langen Seite, das reicht für Maßketten

export interface GelesenerPlan {
  daten: string;
  v: number;
} // v: Höhe durch Breite

function alsBild(quelle: CanvasImageSource, b: number, h: number): GelesenerPlan {
  const f = Math.min(1, MAX / Math.max(b, h));
  const c = document.createElement("canvas");
  c.width = Math.round(b * f);
  c.height = Math.round(h * f);
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff";
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(quelle, 0, 0, c.width, c.height);
  return { daten: c.toDataURL("image/jpeg", 0.85).split(",")[1], v: c.height / c.width };
}

// Das Lesen von PDF-Dateien wird erst geladen, wenn jemand eine auswählt.
async function ladePdf(f: File) {
  const [pdf, arbeiter] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = arbeiter.default;
  return pdf.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false }).promise;
}

// Ist die gewählte Datei ein PDF?
export const istPdf = (f: File): boolean => f.type === "application/pdf" || /\.pdf$/i.test(f.name);

// Bei mehreren Seiten entscheidet der Nutzer über `frage`, welche es ist.
export async function liesBauplan(f: File, frage: (seiten: number) => number | null): Promise<GelesenerPlan | null> {
  if (istPdf(f)) {
    const d = await ladePdf(f);
    try {
      const nr = d.numPages > 1 ? frage(d.numPages) : 1;
      if (!nr) return null;
      const s = await d.getPage(Math.min(d.numPages, Math.max(1, nr)));
      const roh = s.getViewport({ scale: 1 });
      const v = s.getViewport({ scale: MAX / Math.max(roh.width, roh.height) });
      const c = document.createElement("canvas");
      c.width = Math.round(v.width);
      c.height = Math.round(v.height);
      await s.render({ canvasContext: c.getContext("2d")!, viewport: v }).promise;
      return alsBild(c, c.width, c.height);
    } finally {
      void d.destroy();
    }
  }

  const url = URL.createObjectURL(f);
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
