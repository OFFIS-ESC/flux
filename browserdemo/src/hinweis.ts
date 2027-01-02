// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was die Demo selbst anzeigt: den Start und einen Hinweis, dass alles erfunden ist.
const INSTALLIEREN = "https://github.com/OFFIS-ESC/flux#installieren";

const STIL = `
.demo-start { position: fixed; inset: 0; z-index: 99999; display: grid; place-content: center; gap: 14px;
  justify-items: center; padding: 24px; text-align: center; background: #fff; color: #1d2b16;
  font: 16px/1.5 "Inter Variable", system-ui, sans-serif; }
.demo-start p { margin: 0; max-width: 34em; }
.demo-start b { font-size: 20px; }
.demo-start progress { width: min(280px, 70vw); accent-color: #2f6a00; }
.demo-start pre { max-width: 90vw; max-height: 40vh; overflow: auto; text-align: left; font-size: 12px; }
html[data-design="dunkel"] .demo-start { background: #10181c; color: #e6ece8; }
.demo-hinweis { position: relative; display: flex; gap: 4px 14px; align-items: center; justify-content: center;
  flex-wrap: wrap; padding: 7px 44px 7px 14px; background: #2f6a00; color: #fff;
  font: 14px/1.4 "Inter Variable", system-ui, sans-serif; }
.demo-hinweis a { color: #fff; font-weight: 600; }
.demo-hinweis button { position: absolute; right: 0; top: 0; width: 40px; height: 34px; border: 0; background: none;
  color: #fff; font-size: 20px; cursor: pointer; }
`;

function bau(name: string, html: string): HTMLElement {
  const element = document.createElement("div");
  element.className = name;
  element.innerHTML = html;
  return element;
}

// Deckt die Seite ab, bis das Beispielhaus bereit ist. Danach bleibt oben der Hinweis, den man schließen kann.
export function zeigeStart(): { fertig: () => void } {
  const stil = document.createElement("style");
  stil.textContent = STIL;
  document.head.append(stil);
  const start = bau(
    "demo-start",
    `<b>FLUX richtet ein Beispielhaus ein</b><progress></progress>
     <p>Das dauert einige Sekunden. Das Haus ist erfunden und läuft nur in deinem Browser.</p>`,
  );
  start.setAttribute("role", "status");
  document.body.prepend(start);

  return {
    fertig() {
      start.remove();
      const hinweis = bau(
        "demo-hinweis",
        `<span>Diese Demo läuft nur in deinem Browser.</span>
         <a href="${INSTALLIEREN}">FLUX installieren</a><button aria-label="Hinweis schließen">×</button>`,
      );
      hinweis.querySelector("button")!.onclick = () => hinweis.remove();
      document.body.prepend(hinweis);
    },
  };
}

// Die Demo startet nicht, zum Beispiel in einem sehr alten Browser.
export function zeigeFehler(text: string): void {
  const start = document.querySelector(".demo-start");
  if (!start) return console.error(text);
  start.innerHTML = `<b>Die Demo startet hier nicht</b><p>Sie braucht einen aktuellen Browser. Auf deinem Rechner läuft sie
    auch ohne: <a href="${INSTALLIEREN}">So installierst du FLUX</a>.</p><pre></pre>`;
  start.querySelector("pre")!.textContent = text;
}
