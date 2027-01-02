// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Läuft vor der Oberfläche: startet das Beispielhaus im Hintergrund und leitet alle Anfragen an FLUX dorthin.
import type { AnSeite, VonSeite } from "./nachrichten";
import { zeigeFehler, zeigeStart } from "./hinweis";

const haus = new Worker(new URL("./haus.ts", import.meta.url), { type: "module" });
const sende = (nachricht: VonSeite) => haus.postMessage(nachricht);
const start = zeigeStart();

// Wer auf die Teile einer Antwort wartet.
interface Wartend {
  kopf(status: number, kopfzeilen: Record<string, string>): void;
  teil(daten: Uint8Array): void;
  ende(): void;
}
const wartend = new Map<number, Wartend>();
let letzte = 0;

haus.addEventListener("message", ({ data }: MessageEvent<AnSeite>) => {
  if (data.art === "bereit") return start.fertig();
  if (data.art === "fehler") return zeigeFehler(data.text);
  const ziel = wartend.get(data.id);
  if (data.art === "kopf") ziel?.kopf(data.status, data.kopfzeilen);
  if (data.art === "teil") ziel?.teil(data.daten);
  if (data.art === "ende") {
    wartend.delete(data.id);
    ziel?.ende();
  }
});
haus.addEventListener("error", (e) => zeigeFehler(e.message));

function frage(methode: string, url: string, kopfzeilen: Record<string, string>, inhalt: ArrayBuffer, ziel: Wartend) {
  const id = ++letzte;
  wartend.set(id, ziel);
  sende({ art: "frage", id, methode, url, kopfzeilen, inhalt });
  return () => {
    wartend.delete(id);
    sende({ art: "abbruch", id });
  };
}

// Pfad einer Anfrage an FLUX, sonst null. Karten und Ortssuche gehen wie gewohnt ins Internet.
const ordner = new URL(".", document.baseURI).href;
function fluxPfad(adresse: string): string | null {
  const voll = new URL(adresse, document.baseURI).href;
  return voll.startsWith(ordner) && /^(api|sink)\//.test(voll.slice(ordner.length))
    ? `/${voll.slice(ordner.length)}`
    : null;
}

const holen = window.fetch.bind(window);

window.fetch = async (ziel, angaben) => {
  const anfrage = ziel instanceof Request ? ziel : null;
  const pfad = fluxPfad(anfrage?.url ?? String(ziel));
  if (pfad == null) return holen(ziel, angaben);
  const voll = new Request(anfrage ?? new URL(String(ziel), document.baseURI), angaben);
  const inhalt = await voll.arrayBuffer();
  return new Promise((fertig, fehler) => {
    const teile: BlobPart[] = [];
    let kopf: ResponseInit = {};
    const brich = frage(voll.method, pfad, Object.fromEntries(voll.headers), inhalt, {
      kopf: (status, headers) => (kopf = { status, headers }),
      teil: (daten) => teile.push(daten as Uint8Array<ArrayBuffer>),
      ende: () => fertig(new Response(teile.length ? new Blob(teile) : null, kopf)),
    });
    const abbruch = () => {
      brich();
      fehler(new DOMException("Abgebrochen", "AbortError"));
    };
    if (voll.signal.aborted) abbruch();
    else voll.signal.addEventListener("abort", abbruch);
  });
};

// Laufende Messwerte. Die Oberfläche benutzt nur onopen, onmessage, onerror und close.
class Messwerte {
  onopen: (() => void) | null = null;
  onmessage: ((ereignis: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  close: () => void;

  constructor(adresse: string) {
    const text = new TextDecoder();
    this.close = frage("GET", fluxPfad(adresse)!, {}, new ArrayBuffer(0), {
      kopf: (status) => (status === 200 ? this.onopen?.() : this.onerror?.()),
      teil: (daten) => {
        const zeile = text.decode(daten);
        if (zeile.startsWith("data: ")) this.onmessage?.({ data: zeile.slice(6).trim() });
      },
      ende: () => this.onerror?.(),
    });
  }
}
window.EventSource = Messwerte as unknown as typeof EventSource;

// Bilder holt der Browser selbst und fände sie nicht. Sie werden geladen und als fertige Daten eingesetzt.
async function ersetzeBild(element: Element): Promise<void> {
  const name = element instanceof HTMLImageElement ? "src" : "href";
  const adresse = element.getAttribute(name);
  if (!adresse || !fluxPfad(adresse) || element instanceof HTMLAnchorElement) return;
  const antwort = await window.fetch(adresse);
  if (!antwort.ok || element.getAttribute(name) !== adresse) return;
  element.setAttribute(name, URL.createObjectURL(await antwort.blob()));
}

new MutationObserver((aenderungen) => {
  for (const { type, target, addedNodes } of aenderungen) {
    if (type === "attributes") void ersetzeBild(target as Element);
    for (const neu of addedNodes) {
      if (!(neu instanceof Element)) continue;
      for (const bild of [neu, ...neu.querySelectorAll("img, image")]) {
        if (/^(img|image)$/i.test(bild.tagName)) void ersetzeBild(bild);
      }
    }
  }
}).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["src", "href"] });

// Dasselbe für Dateien zum Herunterladen.
document.addEventListener("click", async (e) => {
  const verweis = (e.target as Element | null)?.closest?.("a[href]");
  const adresse = verweis?.getAttribute("href");
  if (!adresse || adresse.startsWith("#") || !fluxPfad(adresse)) return;
  e.preventDefault();
  const antwort = await window.fetch(adresse);
  const name = /filename="([^"]+)"/.exec(antwort.headers.get("content-disposition") ?? "")?.[1];
  const laden = document.createElement("a");
  laden.href = URL.createObjectURL(await antwort.blob());
  laden.download = name ?? "flux";
  laden.click();
});
