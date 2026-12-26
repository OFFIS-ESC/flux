// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Prüft einmal am Tag, ob auf GitHub eine neuere Version veröffentlicht wurde.
// FLUX zeigt das an. Eingespielt wird erst auf Knopfdruck (siehe einspielen.ts).

import { ALS_APP } from "./config.js";
import * as db from "./db.js";
import { einspielStand, meldeErgebnis, spieleEin, type Einspielen } from "./einspielen.js";
import { sendNtfy } from "./notify.js";

const REPO = "OFFIS-ESC/flux";
const API = process.env.FLUX_UPDATE_API || `https://api.github.com/repos/${REPO}/releases/latest`;
export interface UpdateStand { aktuell: string; neueste: string | null; verfuegbar: boolean; url: string; notizen: string; datum: string | null; geprueft: string | null; fehler: string | null; an: boolean; art: "homeassistant" | "container" | "direkt"; paket: boolean; ausgeblendet: boolean; einspielen: Einspielen }
const nummer = (v: string | null) => Number(/^v?(\d+)$/.exec(v ?? "")?.[1] ?? NaN);
export const istNeuer = (neu: string | null, alt: string) => nummer(neu) > nummer(alt);
let paket: { version: string; paket: string; summen: string } | null = null;
let cache: Pick<UpdateStand, "neueste" | "url" | "notizen" | "datum" | "geprueft" | "fehler"> = { neueste: null, url: `https://github.com/${REPO}/releases`, notizen: "", datum: null, geprueft: null, fehler: null };

const an = () => db.getSettingRaw("updateSuche") !== "aus";
export const setzeUpdateSuche = (v: boolean) => db.setSettingRaw("updateSuche", v ? "an" : "aus");
export function updateStand(aktuell: string): UpdateStand { return { aktuell, ...cache, verfuegbar: istNeuer(cache.neueste, aktuell), an: an(), art: ALS_APP ? "homeassistant" : process.env.FLUX_CONTAINER ? "container" : "direkt", paket: !!paket && paket.version === cache.neueste, ausgeblendet: !!cache.neueste && db.getSettingRaw("updateAusgeblendet") === cache.neueste, einspielen: einspielStand() }; }
export function blendeAus(): void { if (cache.neueste) db.setSettingRaw("updateAusgeblendet", cache.neueste); }
export async function spieleNeuesteEin(aktuell: string): Promise<void> {
  await sucheUpdate(aktuell);
  if (!istNeuer(cache.neueste, aktuell)) throw new Error(cache.fehler ?? "FLUX ist schon auf dem neuesten Stand.");
  if (!paket) throw new Error("Zu dieser Version gibt es noch kein fertiges Paket. Bitte später erneut versuchen.");
  await spieleEin({ art: "netz", ...paket }, aktuell);
}
export async function sucheUpdate(aktuell: string): Promise<UpdateStand> {
  const geprueft = new Date().toISOString();
  try {
    const r = await fetch(API, { headers: { Accept: "application/vnd.github+json", "User-Agent": `FLUX/${aktuell}` }, signal: AbortSignal.timeout(10000) });
    if (r.status === 404) cache = { ...cache, neueste: null, geprueft, fehler: null };
    else if (!r.ok) cache = { ...cache, geprueft, fehler: `GitHub antwortet mit Status ${r.status}` };
    else {
      const j: any = await r.json(), tag = String(j.tag_name ?? ""), datei = (n: string) => String((j.assets ?? []).find((a: any) => a?.name === n)?.browser_download_url ?? ""), p = datei(`flux-${tag}-fertig.zip`), su = datei("SHA256SUMS");
      paket = p && su ? { version: tag, paket: p, summen: su } : null;
      const url = String(j.html_url ?? ""); cache = { neueste: String(j.tag_name ?? "") || null, url: url.startsWith("https://github.com/") ? url : cache.url, notizen: String(j.body ?? "").slice(0, 8000), datum: j.published_at ?? null, geprueft, fehler: null };
    }
  } catch { cache = { ...cache, geprueft, fehler: "GitHub ist nicht erreichbar" }; }
  return updateStand(aktuell);
}
export function starteUpdateSuche(aktuell: string): void {
  const lauf = async () => { if (!an()) return; const s = await sucheUpdate(aktuell); if (!s.verfuegbar || db.getSettingRaw("updateGemeldet") === s.neueste) return;
    db.setSettingRaw("updateGemeldet", s.neueste!); db.addLog(db.LOG_LEVELS.info, "update", `Neue Version ${s.neueste} verfügbar`);
    void sendNtfy(`FLUX ${s.neueste} ist da. Installiert ist ${aktuell}. Einspielen kannst du es in FLUX auf der Übersicht.`, { title: "FLUX: Neue Version", tags: ["package"], triggerId: "system:update" }).catch(() => {});
  };
  setTimeout(lauf, 60_000).unref(); setInterval(lauf, 86400_000).unref();
  meldeErgebnis(); setInterval(meldeErgebnis, 30_000).unref();
}
