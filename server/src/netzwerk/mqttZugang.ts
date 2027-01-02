// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Anmeldung am eingebauten MQTT-Broker.
//
// Ab Werk nimmt der Broker jede Verbindung an, wie in früheren Versionen. Der Schutz lässt sich
// in zwei Stufen einschalten:
//
//   zugang  Nur die Nachrichten der RFID-Leser sind geschützt. Alles andere läuft weiter, auch
//           ohne Anmeldung. Damit ist die Tür schon sicher, ohne dass jedes Gerät umgestellt ist.
//   alle    Jedes Gerät braucht einen Zugang.
//
// Gespeichert werden nur Prüfwerte der Passwörter. Wer sich gerade womit anmeldet, merkt sich
// FLUX im Arbeitsspeicher, damit vor dem Einschalten sichtbar ist, was noch fehlt.

import { createHash, randomBytes, randomInt } from "node:crypto";
import type { AedesPublishPacket, Client, PublishPacket, Subscription } from "aedes";
import { passwortHash, passwortStimmt } from "../nutzer/auth.js";
import * as db from "../db.js";
import { INTERN } from "./mqttIntern.js";
import { getSources } from "../poller.js";
import type { SourceConfig } from "../quellen/sources.js";
import { behoben, stoerung } from "../betrieb/stoerungen.js";

export type Stufe = "aus" | "zugang" | "alle";

interface Zugang {
  id: string;
  name: string;
  benutzer: string;
  hash: string;
  leser: boolean;
  erstellt: string;
}

const lies = (): { stufe: Stufe; zugaenge: Zugang[] } => {
  try {
    return { stufe: "aus", zugaenge: [], ...JSON.parse(db.getSettingRaw("mqttZugang") || "{}") };
  } catch {
    return { stufe: "aus", zugaenge: [] };
  }
};

let stand: ReturnType<typeof lies> | null = null;
const schutz = () => (stand ??= lies());
const speichere = () => db.setSettingRaw("mqttZugang", JSON.stringify(schutz()));

// Themen der RFID-Leser am eingebauten Broker: Karten, PINs und die Antworten darauf.
export const leserBasis = (s: SourceConfig): string => (s.readerTopicBase ?? "zutritt/reader").replace(/\/+$/, "");

const eigeneLeser = () =>
  getSources().filter((s) => s.role === "accessReader" && !(s.geraeteMqttExtern && s.geraeteMqttHost));

// Gehört das Thema zu einem Kartenleser? Diese Themen sind besonders geschützt.
export const istLeserThema = (t: string): boolean =>
  eigeneLeser().some((s) => {
    const b = leserBasis(s);
    return t === b || t.startsWith(`${b}/`);
  });

// ---- Verbindungen --------------------------------------------------------------
interface Verbindung {
  zugang: string | null;
  intern: boolean;
  leser: boolean;
  ip: string;
  client: Client;
}

const aktiv = new Map<Client, Verbindung>();
// Reißt eine Verbindung ab, verschickt der Broker noch die hinterlegte letzte Nachricht des Geräts. Dafür gelten
// seine bisherigen Rechte. Von FLUX getrennte Verbindungen stehen hier nicht.
const beendet = new WeakMap<Client, Verbindung>();

// Zuletzt gesehene Geräte je Adresse. Die Kennung taugt nicht als Schlüssel, manche Geräte würfeln sie.
interface Gesehen {
  ip: string;
  id: string;
  name: string | null;
  grund: "ok" | "ohne" | "falsch";
  abgelehnt: boolean;
  themen: string[];
  leser: boolean;
  zuletzt: number;
}

const gesehen = new Map<string, Gesehen>();
const platz = (ip: string, name: string | null) => `${ip}|${name ?? ""}`;

const ipVon = (c: Client | null): string => {
  const x = (c as any)?.conn?.remoteAddress ?? "";
  return String(x).replace(/^::ffff:/, "") || "unbekannt";
};

const nameVon = (id: string | null | undefined) => schutz().zugaenge.find((z) => z.id === id)?.name ?? null;

function merke(client: Client, angaben: Partial<Gesehen>): Gesehen {
  const ip = ipVon(client);
  const name = angaben.name ?? nameVon(aktiv.get(client)?.zugang);
  const schluessel = platz(ip, name);
  const eintrag: Gesehen = {
    grund: name ? "ok" : "ohne",
    abgelehnt: false,
    themen: [],
    leser: false,
    ...gesehen.get(schluessel),
    ...angaben,
    ip,
    name,
    id: client.id ?? "",
    zuletzt: Date.now(),
  };

  gesehen.delete(schluessel);
  gesehen.set(schluessel, eintrag);
  if (gesehen.size > 200) gesehen.delete(gesehen.keys().next().value!);
  return eintrag;
}

// Gelungene Prüfungen kurz merken: Geräte verbinden sich oft neu, und die Prüfung ist absichtlich langsam.
const gemerkt = new Map<string, string>();
const schluessel = (z: Zugang, p: string) => createHash("sha256").update(`${z.hash}\n${p}`).digest("hex");
const versuche = new Map<string, { n: number; ab: number }>();

async function pruefe(benutzer: string, passwort: string, ip: string): Promise<Zugang | null> {
  const zugang = schutz().zugaenge.find((x) => x.benutzer === benutzer);
  if (!zugang || passwort.length > 200) return null;
  if (gemerkt.get(zugang.id) === schluessel(zugang, passwort)) return zugang;
  // Bremse gegen Durchprobieren: höchstens zehn langsame Prüfungen je Adresse und Minute.
  const versuch = versuche.get(ip);
  if (versuch && Date.now() - versuch.ab < 60_000) {
    if (versuch.n >= 10) return null;
    versuch.n++;
  } else {
    if (versuche.size > 2000) versuche.clear();
    versuche.set(ip, { n: 1, ab: Date.now() });
  }

  if (!(await passwortStimmt(passwort, zugang.hash))) return null;
  gemerkt.set(zugang.id, schluessel(zugang, passwort));
  versuche.delete(ip);
  return zugang;
}

const nein = (code: number) =>
  Object.assign(new Error(code === 4 ? "Benutzer oder Passwort falsch" : "Anmeldung nötig"), { returnCode: code });

export const brokerRechte = {
  authenticate(
    client: Client,
    benutzer: Readonly<string | undefined>,
    passwort: Readonly<Buffer | undefined>,
    fertig: (e: any, ok: boolean | null) => void,
  ): void {
    void (async () => {
      const ip = ipVon(client);
      const nutzername = benutzer ?? "";
      const kennwort = passwort?.toString("utf8") ?? "";
      if (nutzername === INTERN.benutzer && kennwort === INTERN.passwort) {
        aktiv.set(client, { zugang: null, intern: true, leser: true, ip, client: client });
        return fertig(null, true);
      }
      const zugang = nutzername ? await pruefe(nutzername, kennwort, ip) : null;
      const grund = zugang ? "ok" : nutzername ? "falsch" : "ohne";
      if (!zugang) {
        // Ein Gerät ohne Anmeldung darf ein angemeldetes nicht verdrängen, indem es dessen Kennung benutzt.
        const belegt = [...aktiv.values()].some((x) => x.zugang && x.client.id === client.id);
        if (schutz().stufe === "alle" || (schutz().stufe !== "aus" && belegt)) {
          merke(client, { grund, abgelehnt: true });
          melde(ip, nutzername ? "falsch" : "ohne");
          return fertig(nein(grund === "falsch" ? 4 : 5), false);
        }
      }

      aktiv.set(client, { zugang: zugang?.id ?? null, intern: false, leser: !!zugang?.leser, ip, client: client });
      merke(client, { name: zugang?.name ?? null, grund, abgelehnt: false });
      if (zugang) {
        behoben(`mqttab:${ip}`);
        umgestellt(ip);
      }
      fertig(null, true);
    })().catch(() => fertig(nein(5), false));
  },
  authorizePublish(client: Client | null, packet: PublishPacket, fertig: (e?: Error | null) => void): void {
    if (packet.topic.startsWith("$SYS/")) return fertig(new Error("$SYS/ ist reserviert"));
    if (!client) return fertig(null);
    const verbindung = aktiv.get(client) ?? beendet.get(client);
    const leser = istLeserThema(packet.topic);
    if (verbindung?.intern) return fertig(null);
    const geraet: Partial<Gesehen> & { themen: string[] } = aktiv.has(client) ? merke(client, {}) : { themen: [] };
    const kurz = packet.topic.split("/").slice(0, 2).join("/");
    if (!geraet.themen.includes(kurz) && geraet.themen.length < 6) geraet.themen.push(kurz);
    if (leser) geraet.leser = true;
    if (leser && gesperrt(verbindung)) {
      geraet.abgelehnt = true;
      melde(ipVon(client), "leser");
      return fertig(new Error(`${packet.topic} nur mit Zugang für RFID-Leser`));
    }

    fertig(null);
  },
  // Ein Abo wie „#“ bleibt erlaubt, die geschützten Nachrichten kommen nur nicht an.
  authorizeSubscribe(
    _c: Client | null,
    sub: Subscription,
    fertig: (e: Error | null, sub?: Subscription | null) => void,
  ): void {
    fertig(null, sub);
  },
  authorizeForward(c: Client, packet: AedesPublishPacket): AedesPublishPacket | null | void {
    return istLeserThema(packet.topic) && gesperrt(aktiv.get(c)) ? null : packet;
  },
};

const gesperrt = (v: Verbindung | undefined) => schutz().stufe !== "aus" && !v?.leser;
// Mit eigenem Zugang angemeldet, also nicht bloß geduldet?
export const istAngemeldet = (c: Client): boolean => !!aktiv.get(c)?.zugang;

// Abmeldung eines Geräts vom Broker festhalten.
export const verbindungWeg = (c: Client) => {
  const v = aktiv.get(c);
  if (!v) return;
  beendet.set(c, v);
  aktiv.delete(c);
  if (!v.zugang && !v.intern) umgestellt(v.ip);
};

// Ein Gerät, das jetzt angemeldet ist, verschwindet aus der Liste der übrigen. Seine alte Verbindung kann
// noch minutenlang offen aussehen, deshalb wird auch beim Trennen geprüft.
function umgestellt(ip: string): void {
  const l = [...aktiv.values()].filter((x) => x.ip === ip && !x.intern);
  if (l.some((x) => x.zugang) && !l.some((x) => !x.zugang)) gesehen.delete(platz(ip, null));
}

function melde(ip: string, grund: "ohne" | "falsch" | "leser") {
  stoerung(`mqttab:${ip}`, {
    stufe: grund === "leser" ? "fehler" : "warnung",
    ereignis: true,
    titel:
      grund === "leser" ? "Ein RFID-Leser sendet ohne gültigen Zugang" : "Ein Gerät wurde vom MQTT-Broker abgewiesen",
    folge:
      grund === "leser"
        ? "Karten und PINs von diesem Leser werden nicht beachtet. Ist es dein Leser, öffnet er gerade nicht."
        : "Seine Werte kommen nicht bei FLUX an.",
    tun:
      grund === "falsch"
        ? "Prüfe Benutzer und Passwort im Gerät."
        : "Ist es dein Gerät, lege unter „Nutzer & Zugriff“ einen Zugang an und trage ihn im Gerät ein.",
    detail: `${ip}: ${grund === "falsch" ? "Benutzer oder Passwort falsch" : "keine Anmeldung"}`,
    seite: "zugriff",
  });
}

// ---- Verwaltung ----------------------------------------------------------------
const ZEICHEN = "abcdefghjkmnpqrstuvwxyz23456789"; // ohne leicht zu verwechselnde
const neuesPasswort = () => Array.from({ length: 16 }, () => ZEICHEN[randomInt(ZEICHEN.length)]).join("");

const trenne = (f: (v: Verbindung) => boolean) => {
  for (const v of [...aktiv.values()]) {
    if (!v.intern && f(v)) {
      aktiv.delete(v.client);
      v.client.close();
    }
  }
};

// Zustand für die Einstellungsseite: Schutzstufe, Zugänge und verbundene Geräte.
export function mqttSchutz() {
  const verbunden = new Set([...aktiv.values()].filter((v) => !v.intern).map((v) => platz(v.ip, nameVon(v.zugang))));
  const tag = Date.now() - 86400_000;
  return {
    ok: true,
    stufe: schutz().stufe,
    leserDa: eigeneLeser().length > 0,
    zugaenge: schutz().zugaenge.map(({ hash: _h, ...z }) => ({
      ...z,
      verbunden: [...aktiv.values()].filter((v) => v.zugang === z.id).length,
    })),
    geraete: [...gesehen.values()]
      .filter((g) => verbunden.has(platz(g.ip, g.name)) || g.zuletzt > tag)
      .map((g) => ({ ...g, verbunden: verbunden.has(platz(g.ip, g.name)) }))
      .sort((a, b) => Number(a.grund === "ok") - Number(b.grund === "ok") || b.zuletzt - a.zuletzt),
  };
}

// Zugang für ein Gerät anlegen. Das Passwort wird nur hier einmal ausgegeben.
export async function legeAn(
  name: string,
  leser: boolean,
): Promise<{ ok: boolean; error?: string; benutzer?: string; passwort?: string }> {
  const bezeichnung = name.trim().slice(0, 60);
  if (!bezeichnung) return { ok: false, error: "Gib dem Zugang einen Namen, zum Beispiel den des Geräts." };
  const basis =
    bezeichnung
      .toLowerCase()
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24) || "geraet";

  const passwort = neuesPasswort();
  const hash = await passwortHash(passwort);
  let benutzer = basis;
  for (let i = 2; schutz().zugaenge.some((z) => z.benutzer === benutzer); i++) benutzer = `${basis}-${i}`;
  schutz().zugaenge.push({
    id: randomBytes(6).toString("hex"),
    name: bezeichnung,
    benutzer,
    hash,
    leser,
    erstellt: new Date().toISOString(),
  });

  speichere();
  db.addLog(db.LOG_LEVELS.info, "zugriff", `MQTT-Zugang angelegt: ${bezeichnung}`);
  return { ok: true, benutzer, passwort };
}

// Neues Passwort für einen Zugang. Das alte gilt sofort nicht mehr.
export async function erneuere(
  id: string,
): Promise<{ ok: boolean; error?: string; benutzer?: string; passwort?: string }> {
  const z = schutz().zugaenge.find((x) => x.id === id);
  if (!z) return { ok: false, error: "Diesen Zugang gibt es nicht mehr." };
  const passwort = neuesPasswort();
  z.hash = await passwortHash(passwort);
  gemerkt.delete(id);
  speichere();
  trenne((v) => v.zugang === id);
  return { ok: true, benutzer: z.benutzer, passwort };
}

// Zugang löschen und seine Verbindungen trennen.
export function entferne(id: string): boolean {
  const s = schutz();
  const n = s.zugaenge.length;
  s.zugaenge = s.zugaenge.filter((z) => z.id !== id);
  gemerkt.delete(id);
  if (s.zugaenge.length === n) return false;
  speichere();
  trenne((v) => v.zugang === id);
  return true;
}

// Wer muss sich am Broker anmelden: niemand, nur Zugänge mit Passwort oder alle?
export function setzeStufe(stufe: Stufe): void {
  schutz().stufe = stufe;
  speichere();
  db.addLog(
    db.LOG_LEVELS.info,
    "zugriff",
    `Schutz des MQTT-Brokers: ${stufe === "alle" ? "alle Geräte" : stufe === "zugang" ? "nur RFID-Leser" : "aus"}`,
  );

  if (stufe === "alle") {
    trenne((v) => !v.zugang);
  } else if (stufe === "aus") {
    for (const g of gesehen.values()) behoben(`mqttab:${g.ip}`);
  }
}
