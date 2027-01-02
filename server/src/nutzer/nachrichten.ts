// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wer bekommt welche Push-Nachricht? Jede Meldung gehört zu einem Kanal, zum Beispiel „Netzsteuerung“. Jeder Nutzer
// wählt Kanäle aus und kann darin einzelne Meldungen ausnehmen oder dazunehmen. Kommt eine neue Meldung in einen
// gewählten Kanal, erhält er sie mit.
//
// Bis v827 war ein Kanal ein Empfänger, oft das Handy einer Person. Diese Einträge (ntfyChannels, notifyRouting) gelten
// weiter, bis ein Verwalter sie einem Nutzer zuordnet. Von selbst ordnet FLUX nichts zu, auch nicht bei gleichem Namen.

import { randomBytes } from "node:crypto";
import { FEHLVERSUCH } from "../geraete/accesscontrol.js";
import { DETEKTOR_NAMEN } from "../auswertung/anomaly.js";
import { nutzer, type Nutzer } from "./auth.js";
import * as db from "../db.js";
import { regelGesperrt } from "../homeassistant/bedienung.js";
import { hat, type Rechte } from "./rechte.js";

export interface Meldungsart {
  id: string;
  label: string;
  zugang?: boolean;
  heimat?: string;
} // zugang: nur mit dem Recht „Türschloss und Alarmanlage“, heimat: vorgegebener Kanal

export interface Kanal {
  id: string;
  name: string;
  eigen: boolean;
  nurVerwalter: boolean;
  meldungen: Meldungsart[];
}

export interface Empfang {
  an: boolean;
  server: string;
  topic: string;
  priority: number;
}

export interface Person {
  empfang: Empfang;
  kanaele: string[];
  ausnahmen: Record<string, boolean>;
}

// Abweichungen von der Vorgabe: eigene Kanäle, andere Namen, verschobene Meldungen.
export interface KanalAngaben {
  eigene: Array<{ id: string; name: string }>;
  namen: Record<string, string>;
  nurVerwalter: string[];
  wohin: Record<string, string>;
}

export const NTFY = "https://ntfy.sh";
const SCHLUESSEL = { kanaele: "nachrichtenKanaele", personen: "nachrichtenPersonen" };
const istObjekt = (x: unknown): x is Record<string, any> => !!x && typeof x === "object" && !Array.isArray(x);

const lies = (k: string): Record<string, any> => {
  try {
    const p = JSON.parse(db.getSettingRaw(k) || "null");
    return istObjekt(p) ? p : {};
  } catch {
    return {};
  }
};

const texte = (x: unknown, n: number, laenge = 120): string[] =>
  Array.isArray(x)
    ? [...new Set(x.filter((y) => typeof y === "string").map((y) => y.slice(0, laenge)))].slice(0, n)
    : [];

// ---- Kanäle ---------------------------------------------------------------------
// Alle Meldungen, die es in dieser Installation gibt, nach Themen.
function vorgabe(): Array<{ id: string; name: string; meldungen: Meldungsart[] }> {
  const regeln = db.loadRules();
  const quellen = db.loadSources();
  const tags = (db.loadAccessEntries() as any[]).filter(
    (e) => Array.isArray(e.aktionen) && e.aktionen.some((a: any) => a?.type === "notify"),
  );

  return [
    {
      id: "regeln",
      name: "Automatisierungsregeln",
      meldungen: regeln
        .filter((r) => [...(r.onActions ?? []), ...((r as any).offActions ?? [])].some((a: any) => a.type === "notify"))
        .map((r) => ({
          id: `rule:${r.id}`,
          label: r.name || r.id,
          ...(regelGesperrt(r, regeln) ? { zugang: true } : {}),
        })),
    },
    {
      id: "anomalien",
      name: "Anomalien",
      meldungen: Object.entries(DETEKTOR_NAMEN).map(([id, label]) => ({ id: `anomalie:${id}`, label })),
    },
    {
      id: "netz",
      name: "Netzsteuerung",
      meldungen: [
        { id: "transition:eebus_lpc", label: "Bezug wird begrenzt (§ 14a)" },
        { id: "transition:eebus_lpp", label: "Einspeisung wird begrenzt (§ 9)" },
      ],
    },
    {
      id: "sauger",
      name: "Saugroboter",
      meldungen: quellen.some((s) => s.role === "sauger")
        ? [{ id: "sauger:fehler", label: "Geplante Reinigung startet nicht" }]
        : [],
    },
    {
      id: "waermepumpe",
      name: "Wärmepumpe",
      meldungen: [{ id: "wp:fahrplan_morgen", label: "Automatischer Fahrplan für morgen übernommen" }],
    },
    {
      id: "flux",
      name: "FLUX",
      meldungen: [
        { id: "system:stoerung", label: "Störung, zum Beispiel konnte eine Regel nicht schalten" },
        { id: "system:update", label: "Neue Version verfügbar oder eingespielt" },
      ],
    },
    // Ohne Namen steht hier nie die PIN selbst.
    {
      id: "zugang",
      name: "Zugangskontrolle",
      meldungen: [
        ...(tags.length || quellen.some((s) => s.role === "accessReader")
          ? [{ id: FEHLVERSUCH, label: "Falsche PIN oder unbekannte Karte", zugang: true }]
          : []),
        ...tags.map((e) => ({
          id: `access:${e.id}`,
          label: e.name || (e.art === "pin" ? "PIN ohne Namen" : "Karte ohne Namen"),
          zugang: true,
        })),
      ],
    },
  ];
}

// Was vom vorgegebenen Aufbau der Kanäle abweicht.
export function kanalAngaben(): KanalAngaben {
  return saeubereKanaele(lies(SCHLUESSEL.kanaele));
}

// Nur bekannte Angaben übernehmen.
export function saeubereKanaele(daten: unknown): KanalAngaben {
  const eingabe = istObjekt(daten) ? daten : {};
  const paare = (o: unknown, n: number) =>
    istObjekt(o)
      ? Object.fromEntries(
          Object.entries(o)
            .filter(([, v]) => typeof v === "string" && v.trim())
            .slice(0, 500)
            .map(([k, v]) => [k.slice(0, 120), String(v).trim().slice(0, n)]),
        )
      : {};

  return {
    eigene: (Array.isArray(eingabe.eigene) ? eingabe.eigene : [])
      .filter((k: any) => typeof k?.id === "string" && /^eigen_\w{1,40}$/.test(k.id))
      .slice(0, 50)
      .map((k: any) => ({
        id: k.id,
        name:
          String(k.name ?? "")
            .trim()
            .slice(0, 60) || "Kanal",
      })),
    namen: paare(eingabe.namen, 60),
    nurVerwalter: texte(eingabe.nurVerwalter, 100),
    wohin: paare(eingabe.wohin, 60),
  };
}

// Angaben zu den Kanälen speichern.
export function speichereKanaele(d: unknown): void {
  db.setSettingRaw(SCHLUESSEL.kanaele, JSON.stringify(saeubereKanaele(d)));
}

// Alle Kanäle mit ihren Meldungen. Ein vorgegebener Kanal ohne Meldung erscheint nur, wenn `auchLeere` gesetzt ist.
export function kanaele(auchLeere = false): Kanal[] {
  const angaben = kanalAngaben();
  const vorlage = vorgabe();
  const alle: Kanal[] = [
    ...vorlage.map((k) => ({
      id: k.id,
      name: angaben.namen[k.id] ?? k.name,
      eigen: false,
      nurVerwalter: angaben.nurVerwalter.includes(k.id),
      meldungen: [] as Meldungsart[],
    })),
    ...angaben.eigene.map((k) => ({
      ...k,
      eigen: true,
      nurVerwalter: angaben.nurVerwalter.includes(k.id),
      meldungen: [] as Meldungsart[],
    })),
  ];

  for (const k of vorlage) {
    for (const m of k.meldungen) {
      (alle.find((x) => x.id === angaben.wohin[m.id]) ?? alle.find((x) => x.id === k.id)!).meldungen.push({
        ...m,
        heimat: k.id,
      });
    }
  }

  return alle.filter((k) => auchLeere || k.meldungen.length);
}

// ---- Personen --------------------------------------------------------------------
type Wer = Pick<Rechte, "stufe" | "extras">;

const erlaubt = (k: Kanal, m: Meldungsart, r: Wer): boolean =>
  (!k.nurVerwalter || r.stufe === "verwalten") && (!m.zugang || hat(r as Rechte, "zugang"));

const LEER: Person = { empfang: { an: true, server: "", topic: "", priority: 3 }, kanaele: [], ausnahmen: {} };

function sauberePerson(daten: unknown): Person {
  const eingabe = istObjekt(daten) ? daten : {};
  const empfang = istObjekt(eingabe.empfang) ? eingabe.empfang : {};
  const prioritaet = Math.round(Number(empfang.priority));
  return {
    empfang: {
      an: empfang.an !== false,
      server: /^https?:\/\/[^\s]+$/i.test(String(empfang.server ?? "").trim())
        ? String(empfang.server).trim().slice(0, 200)
        : "",
      topic: String(empfang.topic ?? "")
        .trim()
        .slice(0, 120),
      priority: prioritaet >= 1 && prioritaet <= 5 ? prioritaet : 3,
    },
    kanaele: texte(eingabe.kanaele, 100),
    ausnahmen: istObjekt(eingabe.ausnahmen)
      ? Object.fromEntries(
          Object.entries(eingabe.ausnahmen)
            .filter(([, v]) => typeof v === "boolean")
            .slice(0, 1000)
            .map(([k, v]) => [k.slice(0, 120), v as boolean]),
        )
      : {},
  };
}

// Was ein Nutzer eingestellt hat.
export const person = (id: string): Person => {
  const p = lies(SCHLUESSEL.personen)[id];
  return p ? sauberePerson(p) : structuredClone(LEER);
};

// Einstellungen eines Nutzers speichern.
export function speicherePerson(id: string, p: Partial<Person>): Person {
  const alle = lies(SCHLUESSEL.personen);
  const neu = sauberePerson({ ...person(id), ...p });
  alle[id] = neu;
  db.setSettingRaw(SCHLUESSEL.personen, JSON.stringify(alle));
  return neu;
}

const will = (p: Person, k: Kanal, m: Meldungsart): boolean => p.ausnahmen[m.id] ?? p.kanaele.includes(k.id);
// Ein neues Topic, das niemand errät. Wer es kennt, kann mitlesen.
export const neuesTopic = (): string => `flux-${randomBytes(9).toString("hex")}`;

// Die Auswahl eines Nutzers, nur mit Meldungen, die er sehen darf.
export function auswahl(
  nutzer: Nutzer,
): Array<{ id: string; name: string; an: boolean; meldungen: Array<{ id: string; label: string; an: boolean }> }> {
  const einstellung = person(nutzer.id);
  return kanaele()
    .map((k) => ({
      id: k.id,
      name: k.name,
      an: einstellung.kanaele.includes(k.id),
      meldungen: k.meldungen
        .filter((m) => erlaubt(k, m, nutzer))
        .map((m) => ({ id: m.id, label: m.label, an: will(einstellung, k, m) })),
    }))
    .filter((k) => k.meldungen.length);
}

// Kanäle und Ausnahmen übernehmen. Ausnahmen, die nichts mehr ändern, entfallen.
export function waehle(nutzer: Nutzer, gewaehlt: unknown, ausnahmen: unknown): void {
  const alleKanaele = kanaele();
  const sichtbar = new Set(alleKanaele.filter((k) => k.meldungen.some((m) => erlaubt(k, m, nutzer))).map((k) => k.id));
  const eingeschaltete = texte(gewaehlt, 100).filter((k) => sichtbar.has(k));
  const eingabe = istObjekt(ausnahmen) ? ausnahmen : {};
  speicherePerson(nutzer.id, {
    kanaele: eingeschaltete,
    ausnahmen: Object.fromEntries(
      alleKanaele.flatMap((k) =>
        k.meldungen
          .filter(
            (m) =>
              erlaubt(k, m, nutzer) &&
              typeof eingabe[m.id] === "boolean" &&
              eingabe[m.id] !== eingeschaltete.includes(k.id),
          )
          .map((m) => [m.id, eingabe[m.id] as boolean]),
      ),
    ),
  });
}

// ---- Empfänger einer Meldung --------------------------------------------------------
const alsKanal = (n: Nutzer, e: Empfang): db.NtfyChannel => ({
  id: `nutzer:${n.id}`,
  name: n.name,
  server: e.server || db.loadNotifySettings().server || NTFY,
  topic: e.topic,
  priority: e.priority,
  enabled: e.an,
});

// Adresse eines Nutzers für die Testnachricht.
export const empfaengerVon = (n: Nutzer): db.NtfyChannel => alsKanal(n, person(n.id).empfang);
const adresse = (c: db.NtfyChannel) => `${(c.server || NTFY).replace(/\/+$/, "").toLowerCase()}/${c.topic.trim()}`;

// An wen geht diese Meldung? Nutzer, die sie gewählt haben und sehen dürfen, dazu Empfänger ohne Nutzer. Jede Adresse
// nur einmal.
export function empfaenger(meldung: string): db.NtfyChannel[] {
  const kanal = kanaele().find((x) => x.meldungen.some((m) => m.id === meldung));
  const meldungsart = kanal?.meldungen.find((x) => x.id === meldung);
  const leute =
    kanal && meldungsart
      ? nutzer()
          .filter((n) => erlaubt(kanal, meldungsart, n) && will(person(n.id), kanal, meldungsart))
          .map((n) => alsKanal(n, person(n.id).empfang))
          .filter((c) => c.enabled)
      : [];

  const ids = new Set(db.loadNotifyRouting()[meldung] ?? []);
  const alle = [...leute, ...db.loadNtfyChannels().filter((c) => ids.has(c.id))];
  const gesehen = new Set<string>();
  return alle.filter((c) => {
    if (!c.topic.trim()) return true;
    const a = adresse(c);
    if (gesehen.has(a)) return false;
    gesehen.add(a);
    return true;
  });
}

// ---- Bisherige Empfänger einem Nutzer zuordnen ----------------------------------------
// Adresse und Auswahl gehen auf den Nutzer über, der alte Eintrag entfällt. Meldungen, die der Nutzer nicht sehen darf,
// werden erst genannt und nur nach Bestätigung weggelassen.
export function ordneZu(
  kanalId: string,
  nutzer: Nutzer,
  trotzdem = false,
): { ok: true } | { ok: false; error: string; fehlen?: string[] } {
  const empfaenger = db.loadNtfyChannels().find((x) => x.id === kanalId);
  if (!empfaenger) return { ok: false, error: "Diesen Empfänger gibt es nicht mehr." };
  const einstellung = person(nutzer.id);
  const wege = db.loadNotifyRouting();
  const hin = (m: string) => (wege[m] ?? []).includes(kanalId);
  const gleich = einstellung.empfang.topic && adresse(empfaenger) === adresse(alsKanal(nutzer, einstellung.empfang));
  if (einstellung.empfang.topic && !gleich) {
    return {
      ok: false,
      error: `„${nutzer.name}“ hat schon eine andere Empfangsadresse. Trage sie im Profil aus oder lass „${empfaenger.name}“ als weiteren Empfänger stehen.`,
    };
  }

  const alleKanaele = kanaele();
  const fehlen = alleKanaele.flatMap((k) =>
    k.meldungen.filter((m) => hin(m.id) && !erlaubt(k, m, nutzer)).map((m) => m.label),
  );
  if (fehlen.length && !trotzdem) {
    return { ok: false, error: `„${nutzer.name}“ darf diese Meldungen nicht sehen: ${fehlen.join(", ")}.`, fehlen };
  }
  const ganz = new Set(einstellung.kanaele);
  const aus = { ...einstellung.ausnahmen };
  for (const kanal of alleKanaele) {
    const meldungen = kanal.meldungen.filter((m) => erlaubt(kanal, m, nutzer));
    if (meldungen.length > 1 && meldungen.every((m) => hin(m.id))) {
      ganz.add(kanal.id);
      for (const m of meldungen) delete aus[m.id];
    } else {
      for (const m of meldungen) {
        if (hin(m.id)) {
          if (ganz.has(kanal.id)) {
            delete aus[m.id];
          } else {
            aus[m.id] = true;
          }
        }
      }
    }
  }

  speicherePerson(nutzer.id, {
    empfang: gleich
      ? einstellung.empfang
      : {
          an: empfaenger.enabled,
          server: empfaenger.server === NTFY ? "" : empfaenger.server,
          topic: empfaenger.topic,
          priority: empfaenger.priority ?? 3,
        },
    kanaele: [...ganz],
    ausnahmen: aus,
  });

  db.saveNtfyChannels(db.loadNtfyChannels().filter((x) => x.id !== kanalId));
  db.saveNotifyRouting(
    Object.fromEntries(
      Object.entries(wege)
        .map(([m, l]) => [m, l.filter((x) => x !== kanalId)] as [string, string[]])
        .filter(([, l]) => l.length),
    ),
  );

  return { ok: true };
}

// ---- Sicherung ---------------------------------------------------------------------
// Nach Namen statt Kennung, auf einer anderen Installation haben Nutzer andere Kennungen.
export const exportiere = () => ({
  themen: kanalAngaben(),
  personen: Object.fromEntries(
    nutzer().flatMap((n) => (lies(SCHLUESSEL.personen)[n.id] ? [[n.name, person(n.id)]] : [])),
  ),
});

// Aus einer Sicherung einlesen. Angaben zu Personen, die es hier nicht gibt, entfallen.
export function importiere(d: { themen?: unknown; personen?: unknown }): void {
  if (istObjekt(d.themen)) speichereKanaele(d.themen);
  if (!istObjekt(d.personen)) return;
  for (const [name, p] of Object.entries(d.personen)) {
    const n = nutzer().find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (n && istObjekt(p)) speicherePerson(n.id, p as Partial<Person>);
  }
}
