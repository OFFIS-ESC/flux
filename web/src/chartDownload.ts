// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Macht aus einem Chart ein JPG (als data-URL). Übergeben wird das umschließende Element
// (Karte/Container), das SVG und ggf. HTML-Legende enthält. Das Element wird als
// Bild gerendert und als JPG gespeichert – so, wie es auf dem Bildschirm aussieht.
//
// Ansatz: Das enthaltene SVG wird serialisiert und über eine data-URL in ein
// <img> geladen, dann auf ein Canvas gezeichnet. Zusätzlich wird die HTML-Legende
// (Textzeilen über dem SVG) als einfache Kopfzeile mitgezeichnet, damit der
// Screenshot vollständig ist. Für einen echten Pixel-genauen DOM-Screenshot wäre
// eine Bibliothek nötig; dieser leichte Weg kommt ohne Abhängigkeit aus.

import { helleFarben } from "./ui/design";

// Alle Diagramme in diesem Bereich als ein Bild, in heller Ansicht.
export async function chartAlsJpg(container: HTMLElement): Promise<string | null> {
  const plots = Array.from(container.querySelectorAll<SVGSVGElement>("svg.ui-plot-svg"));
  const svg = container.querySelector<SVGSVGElement>("svg:not(.ui-symbol)");
  if (!svg) return null;

  // SVG serialisieren (mit expliziten Maßen).
  const mass = (e: SVGSVGElement) => {
    const vb = e.viewBox.baseVal;
    return { w: vb?.width || e.clientWidth || 900, h: vb?.height || e.clientHeight || 320 };
  };
  let { w: bildbreite, h: bildhoehe } = mass(svg);
  let clone = svg.cloneNode(true) as SVGSVGElement;
  if (plots.length > 1) {
    // Mehrere Diagramme einer Karte: untereinander in ein gemeinsames Bild.
    clone = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    bildbreite = Math.max(...plots.map((p) => mass(p).w));
    bildhoehe = 0;
    for (const bild of plots) {
      const masse = mass(bild);
      const kopie = bild.cloneNode(true) as SVGSVGElement;
      const schriftzug = document.createElementNS("http://www.w3.org/2000/svg", "text");
      schriftzug.textContent = bild.closest<HTMLElement>("[data-titel]")?.dataset.titel ?? "";
      schriftzug.setAttribute("x", "8");
      schriftzug.setAttribute("y", String(bildhoehe + 16));
      schriftzug.setAttribute("font-size", "13");
      schriftzug.setAttribute("font-family", "Helvetica, Arial, sans-serif");
      schriftzug.setAttribute("fill", "#4a5c65");
      kopie.setAttribute("y", String(bildhoehe + 24));
      kopie.setAttribute("width", String(masse.w));
      kopie.setAttribute("height", String(masse.h));
      clone.append(schriftzug, kopie);
      bildhoehe += masse.h + 30;
    }
  }

  clone.setAttribute("width", String(bildbreite));
  clone.setAttribute("height", String(bildhoehe));
  // Weißer Hintergrund einfügen (JPG hat keine Transparenz).
  const rechteck = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  rechteck.setAttribute("x", "0");
  rechteck.setAttribute("y", "0");
  rechteck.setAttribute("width", String(bildbreite));
  rechteck.setAttribute("height", String(bildhoehe));
  rechteck.setAttribute("fill", "#ffffff");
  clone.insertBefore(rechteck, clone.firstChild);

  const svgText = helleFarben(new XMLSerializer().serializeToString(clone));
  const svgUrl = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgText);

  // Legende (Titel + Legenden-Buttons) als Textzeilen sammeln, um sie oben
  // mitzuzeichnen.
  // Titel für das Bild: bevorzugt die nähere Unterüberschrift des Charts
  // (.chart-title / .chart-titel / .src-fields-head / h4), sonst der h3 des Blocks.
  // So steht beim Hausverbrauch-Chart "Hausverbrauch" statt des Block-Titels.
  const titelEl =
    Array.from(container.querySelectorAll(".chart-title, .chart-titel, .src-fields-head, h4")).find(
      (e) => e.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING,
    ) ?? container.querySelector("h3");
  // Nur den reinen Titel-Text nehmen (ohne mitgewanderte Summen/Buttons): erstes
  // Textkind bevorzugen, sonst der getrimmte Gesamttext bis zum ersten Zeilenumbruch.
  let titel = "";
  if (titelEl) {
    const ersterTextKnoten = Array.from(titelEl.childNodes).find(
      (n) => n.nodeType === Node.TEXT_NODE && (n.textContent?.trim() ?? ""),
    );
    titel = (ersterTextKnoten?.textContent?.trim() || titelEl.textContent?.trim().split("\n")[0] || "").trim();
  }

  const legendeEls = Array.from(container.querySelectorAll(".ww-legend-item, .ui-legende-item:has(.ui-punkt)"));
  const legende = legendeEls
    .filter((el) => !/\b(off|aus)\b/.test(el.className))
    .map((el) => ({
      text: (el.querySelector(".ui-legende-text") ?? el).textContent?.trim() ?? "",
      farbe:
        el.querySelector<HTMLElement>(".ui-punkt")?.dataset.farbe ||
        el.querySelector<HTMLElement>(".ww-legend-dot")?.style.background ||
        "#888",
    }))
    .filter((l) => l.text);

  const skala = 2; // für schärfere Ausgabe
  // Legende vorab auf Zeilen verteilen, damit sie auch bei schmalen Bildern passt.
  const mess = document.createElement("canvas").getContext("2d");
  if (mess) mess.font = "12px system-ui, sans-serif";
  let legendeX = 8,
    zeilen = 1;

  const platz = legende.map((l) => {
    const breite = 14 + (mess?.measureText(l.text).width ?? l.text.length * 7);
    if (legendeX > 8 && legendeX + breite > bildbreite - 4) {
      legendeX = 8;
      zeilen++;
    }
    const p = { x: legendeX, zeile: zeilen - 1 };
    legendeX += breite + 22;
    return p;
  });

  const kopfH = (titel ? 26 : 0) + (legende.length ? 20 * zeilen + 2 : 0) + 8;
  const canvas = document.createElement("canvas");
  canvas.width = bildbreite * skala;
  canvas.height = (bildhoehe + kopfH) * skala;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(skala, skala);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, bildbreite, bildhoehe + kopfH);

  // Titel zeichnen.
  let y = 4;
  if (titel) {
    ctx.fillStyle = "#222";
    ctx.font = "600 15px system-ui, sans-serif";
    ctx.textBaseline = "top";
    ctx.fillText(titel, 8, y);
    y += 24;
  }

  // Legende zeichnen (farbiger Punkt + Text nebeneinander).
  if (legende.length) {
    ctx.font = "12px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    legende.forEach((l, i) => {
      const { x, zeile } = platz[i];
      const ly = y + zeile * 20;
      ctx.fillStyle = l.farbe;
      ctx.beginPath();
      ctx.arc(x + 5, ly + 8, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#333";
      ctx.fillText(l.text, x + 14, ly + 8);
    });
  }

  // SVG-Bild laden und unter den Kopf zeichnen.
  await new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 0, kopfH, bildbreite, bildhoehe);
      resolve();
    };
    img.onerror = () => reject(new Error("SVG konnte nicht gerendert werden"));
    img.src = svgUrl;
  });

  return canvas.toDataURL("image/jpeg", 0.92);
}
