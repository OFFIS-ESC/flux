// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Prüft einmal am Tag, ob auf GitHub eine neuere Version veröffentlicht wurde.
// FLUX zeigt das nur an und installiert nichts von selbst.

import * as db from "./db.js";

const REPO = "OFFIS-ESC/flux";
export interface UpdateStand { aktuell: string; neueste: string | null; verfuegbar: boolean; url: string; notizen: string; datum: string | null; geprueft: string | null; fehler: string | null; an: boolean; art: "container" | "direkt" }
const nummer = (v: string | null) => Number(/^v?(\d+)$/.exec(v ?? "")?.[1] ?? NaN);
export const istNeuer = (neu: string | null, alt: string) => nummer(neu) > nummer(alt);
let cache: Pick<UpdateStand, "neueste" | "url" | "notizen" | "datum" | "geprueft" | "fehler"> = { neueste: null, url: `https://github.com/${REPO}/releases`, notizen: "", datum: null, geprueft: null, fehler: null };

const an = () => db.getSettingRaw("updateSuche") !== "aus";
export const setzeUpdateSuche = (v: boolean) => db.setSettingRaw("updateSuche", v ? "an" : "aus");
export function updateStand(aktuell: string): UpdateStand { return { aktuell, ...cache, verfuegbar: istNeuer(cache.neueste, aktuell), an: an(), art: process.env.FLUX_CONTAINER ? "container" : "direkt" }; }
export async function sucheUpdate(aktuell: string): Promise<UpdateStand> {
  const geprueft = new Date().toISOString();
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json", "User-Agent": `FLUX/${aktuell}` }, signal: AbortSignal.timeout(10000) });
    if (r.status === 404) cache = { ...cache, neueste: null, geprueft, fehler: null };
    else if (!r.ok) cache = { ...cache, geprueft, fehler: `GitHub antwortet mit Status ${r.status}` };
    else { const j: any = await r.json(), url = String(j.html_url ?? ""); cache = { neueste: String(j.tag_name ?? "") || null, url: url.startsWith("https://github.com/") ? url : cache.url, notizen: String(j.body ?? "").slice(0, 8000), datum: j.published_at ?? null, geprueft, fehler: null }; }
  } catch { cache = { ...cache, geprueft, fehler: "GitHub ist nicht erreichbar" }; }
  return updateStand(aktuell);
}
export function starteUpdateSuche(aktuell: string): void {
  const lauf = async () => { if (!an()) return; const s = await sucheUpdate(aktuell); if (s.verfuegbar) db.addLog(db.LOG_LEVELS.info, "update", `Neue Version ${s.neueste} verfügbar`); };
  setTimeout(lauf, 60_000).unref(); setInterval(lauf, 86400_000).unref();
}
