// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen zu anderen Hauszentralen: Home Assistant, ioBroker und openHAB. Passwörter und Token
// werden nie zurückgegeben.

import { fluxRaum } from "../anlage/modell.js";
import { ladeAnlage } from "../anlage/stand.js";
import { Router, type Request, type Response } from "express";
import { DEMO } from "../config.js";
import {
  einKonfig,
  eingangStand,
  haEntitaeten,
  pruefeEingang,
  schlageVor,
  speichereEingang,
  starteEingang,
  type EinKonfig,
} from "../homeassistant/eingang.js";
import { ortVorschlag } from "../zuordnung.js";
import { istSystem, SYSTEMNAME, type SystemArt } from "../systeme/ausdruck.js";
import { ABFRAGE, AUSGANG } from "../systeme/ausgang.js";
import { entitaeten, systemBereit } from "../systeme/zugriff.js";
import { RESTSYSTEME, speichere, zugang, type RestSystem, type Zugang } from "../systeme/zugang.js";
import { erklaere } from "../fehlertexte.js";
import { aendere, vorschau } from "../homeassistant/energie.js";
import { entferneHistorie, historieStand, starteHistorie } from "../homeassistant/historie.js";
import { kanalVon, kandidaten, leseHaus } from "../homeassistant/hausgeraete.js";
import { getSources, setSources } from "../poller.js";
import { validateGridCoreValues } from "./gemeinsam.js";
import type { SourceConfig } from "../sources.js";
import {
  haKonfig,
  haStand,
  pruefeBroker,
  raeumeHa,
  speichereHa,
  starteHomeAssistant,
  type HaKonfig,
} from "../homeassistant.js";

export const router = Router();

// Nur bekannte Felder übernehmen. Ein leeres Passwort heißt „unverändert“.
function eingabe(b: any): Partial<HaKonfig> {
  const n: Partial<HaKonfig> = {};
  if (typeof b?.an === "boolean") n.an = b.an;
  for (const f of ["adresse", "benutzer", "praefix"] as const) {
    if (typeof b?.[f] === "string") n[f] = b[f].trim().slice(0, 300);
  }
  if (typeof b?.passwort === "string" && b.passwort) n.passwort = b.passwort;
  if (n.benutzer === "") n.passwort = "";
  if (Array.isArray(b?.ohne)) n.ohne = b.ohne.filter((x: unknown) => typeof x === "string" && x !== "haus");
  if (Array.isArray(b?.bedienung)) {
    n.bedienung = [...new Set<string>(b.bedienung.filter((x: unknown) => typeof x === "string"))].slice(0, 500);
  }
  return n;
}

router.get("/api/homeassistant", (_req, res) => res.json(haStand()));

router.post("/api/homeassistant", async (req, res) => {
  const r = speichereHa(eingabe(req.body));
  if (!r.ok) return void res.status(400).json(r);
  await starteHomeAssistant();
  res.json(haStand());
});

router.post("/api/homeassistant/pruefen", async (req, res) =>
  res.json(await pruefeBroker({ ...haKonfig(), ...eingabe(req.body) })),
);

router.post("/api/homeassistant/entfernen", async (_req, res) => {
  const r = await raeumeHa();
  res.status(r.ok ? 200 : 409).json(r.ok ? haStand() : r);
});

// ---- Geräte aus Home Assistant in FLUX nutzen ----
const einEingabe = (b: any): Partial<EinKonfig> => ({
  ...(typeof b?.an === "boolean" ? { an: b.an } : {}),
  ...(typeof b?.adresse === "string" ? { adresse: b.adresse.trim().slice(0, 300) } : {}),
  ...(typeof b?.token === "string" && b.token.trim() ? { token: b.token.trim() } : {}),
});

router.get("/api/homeassistant/eingang", (_req, res) => res.json({ ok: true, ...eingangStand() }));

router.post("/api/homeassistant/eingang", async (req, res) => {
  const r = speichereEingang(einEingabe(req.body));
  if (!r.ok) return void res.status(400).json(r);
  await starteEingang();
  res.json({ ok: true, ...eingangStand() });
});

router.post("/api/homeassistant/eingang/pruefen", async (req, res) =>
  res.json(await pruefeEingang({ ...einKonfig(), ...einEingabe(req.body) })),
);

// ---- Energie-Dashboard und Vergangenheit übernehmen ----
router.get("/api/homeassistant/energie", async (_req, res) => {
  const v = await vorschau();
  res.status(v.ok ? 200 : 502).json({ ...v, posten: v.posten.map(({ quelle: _q, ...p }) => p) });
});

// Angelegt wird, was FLUX selbst aus dem Dashboard liest. Der Aufruf nennt, welche Einträge, und was der Nutzer an der
// Zuordnung geändert hat.
router.post("/api/homeassistant/energie/uebernehmen", async (req, res) => {
  const wahl = new Set<string>(
    Array.isArray(req.body?.schluessel) ? req.body.schluessel.filter((x: unknown) => typeof x === "string") : [],
  );
  const v = await vorschau();
  const l = v.posten.filter((p) => wahl.has(p.schluessel) && !p.sperre);
  if (!l.length) {
    return void res.status(400).json({
      ok: false,
      error: v.error ?? (v.verbunden ? "Wähle mindestens einen Eintrag aus." : "Home Assistant ist nicht verbunden."),
    });
  }

  const alleE = await haEntitaeten();
  const fertig = l.map((p) => ({
    p,
    r: aendere(p.quelle?.fields ?? [], req.body?.aenderungen?.[p.schluessel], alleE),
  }));
  const schlecht = fertig.find((x) => x.r.error || !x.r.fields.length);
  if (schlecht) {
    return void res
      .status(400)
      .json({ ok: false, error: `${schlecht.p.name}: ${schlecht.r.error ?? "Es ist kein Wert mehr zugeordnet."}` });
  }

  const mitNetz = l.some((p) => p.schluessel === "netz");
  const neu = fertig.map(
    ({ p, r }) =>
      ({ ...p.quelle, fields: r.fields, id: `quelle_${Math.random().toString(36).slice(2, 10)}` }) as SourceConfig,
  );
  const alle = [
    ...getSources().map((s) => (mitNetz && s.role === "gridEmu" && s.enabled ? { ...s, enabled: false } : s)),
    ...neu,
  ];
  const fehler = validateGridCoreValues(alle);
  if (fehler) return void res.status(400).json({ ok: false, error: fehler });
  setSources(alle);
  const h = req.body?.vergangenheit === true ? starteHistorie() : null;
  res.json({ ok: true, angelegt: neu.map((s) => s.label), ...(h && !h.ok ? { hinweis: h.error } : {}) });
});

router.get("/api/homeassistant/historie", (_req, res) => res.json({ ok: true, ...historieStand() }));

router.post("/api/homeassistant/historie", (_req, res) => {
  const r = starteHistorie();
  res.status(r.ok ? 200 : 409).json(r.ok ? { ok: true, ...historieStand() } : r);
});

router.post("/api/homeassistant/historie/entfernen", (_req, res) => {
  const r = entferneHistorie();
  res.status(r.ok ? 200 : 409).json(r.ok ? { ok: true, ...historieStand() } : r);
});

// ---- Gemeinsam für alle drei Systeme ----
// Welches System meint der Aufruf? Antwortet selbst mit einem Fehler, wenn es das nicht gibt.
const system = (req: Request, res: Response): SystemArt | null => {
  const a = req.params.art;
  if (istSystem(a)) return a;
  res.status(404).json({ ok: false, error: "Dieses System kennt FLUX nicht." });
  return null;
};

const rest = (req: Request, res: Response): RestSystem | null => {
  const a = req.params.art;
  if (RESTSYSTEME.includes(a as RestSystem)) return a as RestSystem;
  res.status(404).json({ ok: false, error: "Dieses System kennt FLUX nicht." });
  return null;
};

// Kurzer Stand aller drei, für die Übersicht auf „Quellen“ und „Senken“.
router.get("/api/systeme", (_req, res) => {
  const quellen = getSources();
  const e = eingangStand();
  const h = haStand();
  const zahl = (art: SystemArt) =>
    quellen.filter((s) => s.connection === art || (s.role === "ccuHub" && s.hubTyp === art)).length;
  const kurz = (x: { an: boolean; verbunden: boolean; fehler: unknown }) => ({
    an: x.an,
    verbunden: x.verbunden,
    fehler: x.fehler,
  });

  res.json({
    ok: true,
    app: e.app,
    systeme: [
      {
        art: "homeassistant",
        quellen: zahl("homeassistant"),
        lesen: kurz(e),
        senden: kurz({ an: h.konfig.an, verbunden: h.verbunden, fehler: h.fehler }),
      },
      ...RESTSYSTEME.map((art) => {
        const z = zugang(art);
        const l = ABFRAGE[art].stand();
        const a = AUSGANG[art];
        return {
          art,
          quellen: zahl(art),
          lesen: kurz(l),
          senden: { an: z.senden, verbunden: a.verbunden, fehler: a.fehler ? a.erklaere(a.fehler) : null },
        };
      }),
    ],
  });
});

router.get("/api/systeme/:art/entitaeten", async (req, res) => {
  const art = system(req, res);
  if (!art) return;
  const e = await entitaeten(art);
  const a = ladeAnlage();
  const bei = art === "homeassistant" ? "ha" : art;
  res.json({
    ok: true,
    verbunden: systemBereit(art),
    entitaeten: e,
    geraete: schlageVor(e, art).map((x) =>
      x.quelle.room ? { ...x, quelle: { ...x.quelle, room: fluxRaum(a, bei, x.quelle.room) } } : x,
    ),
  });
});

// ---- ioBroker und openHAB ----
const restStand = (art: RestSystem) => {
  const { passwort, token, ...z } = zugang(art);
  return {
    ok: true,
    art,
    zugang: { ...z, passwortGesetzt: !!passwort, tokenGesetzt: !!token },
    demo: DEMO,
    lesen: ABFRAGE[art].stand(),
    senden: AUSGANG[art].stand(),
  };
};

// Nur bekannte Felder übernehmen. Ein leeres Passwort oder Token heißt „unverändert“, gelöscht wird es mit dem
// Benutzer.
function restEingabe(b: any): Partial<Zugang> {
  const n: Partial<Zugang> = {};
  for (const f of ["lesen", "senden"] as const) if (typeof b?.[f] === "boolean") n[f] = b[f];
  for (const f of ["adresse", "benutzer"] as const) if (typeof b?.[f] === "string") n[f] = b[f].trim().slice(0, 300);
  if (n.benutzer === "") n.passwort = "";
  if (typeof b?.passwort === "string" && b.passwort) n.passwort = b.passwort;
  if (typeof b?.token === "string" && b.token.trim()) n.token = b.token.trim();
  if (b?.tokenWeg === true) n.token = "";
  if (Array.isArray(b?.ohne)) n.ohne = b.ohne.filter((x: unknown) => typeof x === "string" && x !== "haus");
  if (Array.isArray(b?.bedienung)) {
    n.bedienung = [...new Set<string>(b.bedienung.filter((x: unknown) => typeof x === "string"))].slice(0, 500);
  }
  return n;
}

router.get("/api/systeme/:art", (req, res) => {
  const art = rest(req, res);
  if (art) res.json(restStand(art));
});

router.post("/api/systeme/:art", async (req, res) => {
  const art = rest(req, res);
  if (!art) return;
  const vorher = zugang(art);
  const r = speichere(art, restEingabe(req.body));
  if (!r.ok) return void res.status(400).json(r);
  const z = zugang(art);
  const anders = (["adresse", "benutzer", "passwort", "token"] as const).some((f) => z[f] !== vorher[f]);
  if (anders || z.lesen !== vorher.lesen) await ABFRAGE[art].starte();
  AUSGANG[art].starte();
  res.json(restStand(art));
});

router.post("/api/systeme/:art/pruefen", async (req, res) => {
  const art = rest(req, res);
  if (!art) return;
  if (DEMO) return void res.json({ ok: false, error: "In der Demo gibt es keine Verbindung nach außen." });
  const z = { ...zugang(art), ...restEingabe(req.body) };
  const senden = req.body?.richtung === "senden";
  let weit = false;
  try {
    await ABFRAGE[art].pruefe(z);
    weit = true;
    if (senden) await AUSGANG[art].pruefe(z);
    res.json({ ok: true });
  } catch (e: any) {
    const u = weit ? AUSGANG[art].erklaere(e?.message ?? String(e)) : erklaere(e, { url: z.adresse });
    res.json({ ok: false, error: u.text, tun: u.tun, technisch: u.technisch });
  }
});

router.post("/api/systeme/:art/entfernen", async (req, res) => {
  const art = rest(req, res);
  if (!art) return;
  const r = await AUSGANG[art].raeume();
  if (r.ok) speichere(art, { senden: false });
  res.status(r.ok ? 200 : 409).json(r.ok ? restStand(art) : r);
});

// ---- Licht, Rollläden, Kontakte und Raumklima ----
const hausQuelle = (art: SystemArt) => getSources().find((s) => s.role === "ccuHub" && s.hubTyp === art);

const hausListe = async (art: SystemArt) => {
  const l = getSources().filter((s) => s.enabled);
  return kandidaten(
    await entitaeten(art),
    {
      homematic: l.some((s) => s.role === "ccuHub" && !istSystem(s.hubTyp)),
      hue: l.some((s) => s.role === "hueBridge"),
    },
    art,
  );
};

// Zählt ein Fühler als Raum oder außen? Die Angabe gilt für alle Werte derselben Entität.
const MIT_ORT = new Set(["heizung", "temperatur", "feuchte"]);

const ortVon = (q: SourceConfig | undefined, id: string) =>
  Object.entries(q?.sensorOrt ?? {}).find(([k]) => kanalVon(k) === id)?.[1] ?? null;

const hausStand = async (art: SystemArt) => {
  const q = hausQuelle(art);
  const an = new Set(q?.haGeraete ?? []);
  return {
    ok: true,
    verbunden: systemBereit(art),
    eingerichtet: !!q,
    geraete: (await hausListe(art)).map(({ vorschlag, ...k }) => ({
      ...k,
      gewaehlt: q ? an.has(k.id) : vorschlag,
      ...(MIT_ORT.has(k.art)
        ? {
            ort: ortVon(q, k.id),
            ortVorschlag: ortVorschlag({ name: `${k.name} ${k.geraet ?? ""}`, room: k.raum ?? "" }),
          }
        : {}),
    })),
  };
};

router.get("/api/systeme/:art/haus", async (req, res) => {
  const art = system(req, res);
  if (art) res.json(await hausStand(art));
});

router.post("/api/systeme/:art/haus", async (req, res) => {
  const art = system(req, res);
  if (!art) return;
  if (!systemBereit(art)) {
    return void res.status(409).json({ ok: false, error: `${SYSTEMNAME[art]} ist nicht verbunden.` });
  }
  const wahl = new Set<unknown>(Array.isArray(req.body?.geraete) ? req.body.geraete : []);
  const da = await hausListe(art);
  const q = hausQuelle(art);
  const bekannt = new Set(da.map((k) => k.id));
  // Was gerade fehlt, weil die Integration dort stillsteht, bleibt ausgewählt.
  const haGeraete = [
    ...da.filter((k) => wahl.has(k.id)).map((k) => k.id),
    ...(q?.haGeraete ?? []).filter((id) => !bekannt.has(id)),
  ];
  if (!haGeraete.length && !q) {
    return void res.status(400).json({ ok: false, error: "Wähle mindestens ein Gerät aus." });
  }
  const orte = req.body?.orte && typeof req.body.orte === "object" ? (req.body.orte as Record<string, unknown>) : {};
  const alle = await entitaeten(art);
  const mitOrt = (s: SourceConfig): SourceConfig => ({
    ...s,
    sensorOrt: {
      ...Object.fromEntries(Object.entries(s.sensorOrt ?? {}).filter(([k]) => !((kanalVon(k) ?? "") in orte))),
      ...Object.fromEntries(
        leseHaus(s, alle).hub.subDevices.flatMap((d) => {
          const o = orte[d.channelId];
          return (d.kind === "temperature" || d.kind === "humidity") && (o === "innen" || o === "aussen")
            ? [[d.id, o]]
            : [];
        }),
      ),
    },
  });

  if (q) {
    setSources(getSources().map((s) => (s.id === q.id ? mitOrt({ ...s, haGeraete, enabled: true }) : s)));
  } else {
    const neu = mitOrt({
      id: `quelle_${Math.random().toString(36).slice(2, 10)}`,
      label: `Haus (${SYSTEMNAME[art]})`,
      role: "ccuHub",
      hubTyp: art,
      haGeraete,
      url: "",
      enabled: true,
      intervalSec: 5,
      timeoutMs: 3000,
      fields: [],
    } as SourceConfig);

    // Raumtemperaturen gleich aufzeichnen, daraus ermittelt FLUX, wie schnell das Haus auskühlt.
    neu.persistLabels = leseHaus(neu, alle)
      .hub.subDevices.filter((d) => d.kind === "temperature")
      .map((d) => d.id);
    setSources([...getSources(), neu]);
  }

  res.json(await hausStand(art));
});
