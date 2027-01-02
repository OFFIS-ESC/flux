// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Smart Meter Gateway (SMGW) – lokale HAN-Schnittstelle des Letztverbrauchers.
//
// Standardisierter Zugang gemäß BSI TR-03109-1: Das SMGW stellt dem
// Letztverbraucher (Rolle CON) an der HAN-Schnittstelle nach erfolgreicher
// Authentifizierung LESENDEN Zugriff auf seine Messwerte bereit. Der Transport
// ist TLS-gesichert (HTTPS), die Authentifizierung erfolgt per HTTP Digest
// (RFC 7616). Die Zugangsdaten (Benutzer/Passwort oder ein TLS-Client-Zertifikat)
// sowie die HAN-IP vergibt der Gateway-Administrator = Messstellenbetreiber (MSB).
//
// Die konkrete Ausprägung ist herstellerspezifisch; FLUX unterstützt die zwei in
// Deutschland verbreiteten Varianten und einen generischen Modus:
//   - "ppc":     Power Plus Communications (PPC) – auch EMH CASA, viele MSB.
//                Zustandsbehaftetes HTML-CGI unter /cgi-bin/hanservice.cgi,
//                Default-HAN-IP 192.168.1.200. Jede Antwort trägt ein neues
//                CSRF-Token (<input name="tkn">), das im nächsten POST
//                mitgeschickt werden muss.
//   - "theben":  Theben CONEXA 3.0 – JSON-M2M-Schnittstelle unter /smgw/m2m/.
//                POST mit {"method": ...}; Werte als JSON-"readings".
//   - "generic": Ein frei konfigurierbarer GET-Endpunkt, der die Messwerte als
//                BSI-XML (OBIS-codiert) oder JSON liefert. OBIS-Werte werden
//                heuristisch extrahiert.
//
// Der Zugriff ist bewusst reine Anzeige/Monitoring (lesend). Es werden keine
// Werte in die Energiebilanz eingerechnet (die Rolle "smgw" ist eine reine
// Anzeige-/Infoquelle), um Doppelzählung mit einem vorhandenen Netzzähler zu
// vermeiden.

import https from "node:https";
import http from "node:http";
import crypto from "node:crypto";

// --- Konfiguration (Teilmenge der SourceConfig-Felder) ----------------------
export interface SmgwConfig {
  host: string; // HAN-IP/Host des SMGW (z. B. 192.168.1.200)
  port?: number; // HTTPS-Port, Default 443
  user: string; // Benutzername (vom MSB)
  password: string; // Passwort (vom MSB)
  variant?: "ppc" | "theben" | "generic";
  path?: string; // abweichender Pfad (Default je Variante)
  // TLS-Zertifikat prüfen? Default false (SMGW nutzen i. d. R. selbstsignierte Zertifikate)
  rejectUnauthorized?: boolean;
  timeoutMs?: number; // Timeout je HTTP-Schritt, Default 12000
}

// Ein einzelner OBIS-Messwert.
export interface SmgwReading {
  obis: string; // OBIS-Kennzahl, z. B. "1-0:1.8.0"
  label: string; // Klartext (aus Katalog, sonst OBIS)
  value: number | null; // numerischer Wert (null, wenn nicht parsebar)
  rawValue: string; // roher Wert wie geliefert
  unit: string; // Einheit (Wh/kWh/W/V/A/…)
  timestamp?: string; // Zeitstempel des Werts (ISO oder wie geliefert)
}

// Ein am SMGW geführter Zähler (Messeinrichtung).
export interface SmgwMeter {
  meterId: string; // Geräte-/Zähler-ID (z. B. "1 EMH00 ..." bzw. Usage-Point-ID)
  name?: string; // Anzeigename, falls vorhanden
  readings: SmgwReading[]; // OBIS-Messwerte
}

// Gesamtzustand einer SMGW-Quelle.
export interface SmgwState {
  ok: boolean;
  error?: string;
  at: number; // Zeitpunkt des Abrufs (ms)
  variant: "ppc" | "theben" | "generic";
  gatewayTime?: string; // Systemzeit des SMGW (falls ausgelesen)
  deviceId?: string; // Geräte-ID des Gateways (falls ausgelesen)
  firmware?: string; // Firmware-/Profilangabe (falls ausgelesen)
  meters: SmgwMeter[]; // Zähler mit Messwerten
  tafs: string[]; // erkannte/konfigurierte Tarifanwendungsfälle (TAF)
  profiles: string[]; // erkannte Auswertungs-/Kommunikationsprofile (roh)
  logEntries: string[]; // Einträge aus dem Letztverbraucher-Log (falls lesbar)
  // Abgeleitete Kernwerte (nur wenn eindeutig bestimmbar):
  powerW?: number; // momentane Wirkleistung (saldiert, +Bezug/−Einspeisung)
  bezugKwh?: number; // Zählerstand Bezug gesamt (1-0:1.8.0)
  einspeisungKwh?: number; // Zählerstand Einspeisung gesamt (1-0:2.8.0)
  rawPreview?: string; // gekürzte Rohantwort (zur Transparenz/Diagnose)
}

// --- OBIS-Katalog (Strom) ---------------------------------------------------
// Die gängigen OBIS-Kennzahlen der Wirk-/Blindenergie und Momentanwerte.
const OBIS_LABELS: Record<string, { label: string; unit: string }> = {
  "1-0:1.8.0": { label: "Wirkenergie Bezug, gesamt", unit: "kWh" },
  "1-0:1.8.1": { label: "Wirkenergie Bezug, Tarif 1", unit: "kWh" },
  "1-0:1.8.2": { label: "Wirkenergie Bezug, Tarif 2", unit: "kWh" },
  "1-0:2.8.0": { label: "Wirkenergie Einspeisung, gesamt", unit: "kWh" },
  "1-0:2.8.1": { label: "Wirkenergie Einspeisung, Tarif 1", unit: "kWh" },
  "1-0:2.8.2": { label: "Wirkenergie Einspeisung, Tarif 2", unit: "kWh" },
  "1-0:3.8.0": { label: "Blindenergie Bezug, gesamt", unit: "kvarh" },
  "1-0:4.8.0": { label: "Blindenergie Einspeisung, gesamt", unit: "kvarh" },
  "1-0:16.7.0": { label: "Momentane Wirkleistung (saldiert)", unit: "W" },
  "1-0:1.7.0": { label: "Momentane Bezugsleistung", unit: "W" },
  "1-0:2.7.0": { label: "Momentane Einspeiseleistung", unit: "W" },
  "1-0:36.7.0": { label: "Momentane Wirkleistung L1", unit: "W" },
  "1-0:56.7.0": { label: "Momentane Wirkleistung L2", unit: "W" },
  "1-0:76.7.0": { label: "Momentane Wirkleistung L3", unit: "W" },
  "1-0:32.7.0": { label: "Spannung L1", unit: "V" },
  "1-0:52.7.0": { label: "Spannung L2", unit: "V" },
  "1-0:72.7.0": { label: "Spannung L3", unit: "V" },
  "1-0:31.7.0": { label: "Strom L1", unit: "A" },
  "1-0:51.7.0": { label: "Strom L2", unit: "A" },
  "1-0:71.7.0": { label: "Strom L3", unit: "A" },
  "1-0:14.7.0": { label: "Netzfrequenz", unit: "Hz" },
  "1-0:0.2.0": { label: "Firmware-Version", unit: "" },
  "1-0:96.1.0": { label: "Geräte-Identifikation", unit: "" },
  "0-0:96.1.0": { label: "Geräte-Identifikation", unit: "" },
  "0-0:1.0.0": { label: "Zeitstempel", unit: "" },
};

// Liefert Klartext + Einheit zu einer OBIS-Kennzahl (Katalog, sonst Fallback).
export function obisInfo(obis: string): { label: string; unit: string } {
  // *NN-Betriebsmittel-Suffix (z. B. 1-0:1.8.0*255) für die Suche entfernen.
  const basis = obis.replace(/\*\d+$/, "");
  return OBIS_LABELS[basis] ?? { label: obis, unit: "" };
}

// --- TAF-Referenz (Tarifanwendungsfälle nach BSI TR-03109-1) ----------------
// Dient der Anzeige auf der SMGW-Seite. Die tatsächlich konfigurierten TAFs
// hängen vom Messstellenbetreiber ab und werden – soweit die Schnittstelle sie
// preisgibt – zusätzlich aus den Geräteprofilen erkannt (state.tafs).
export const TAF_KATALOG: Array<{ id: string; name: string; beschreibung: string }> = [
  {
    id: "TAF1",
    name: "Datensparsame Tarife",
    beschreibung: "Nur ein Zählerstand je Abrechnungszeitraum (mind. 1 Monat).",
  },
  { id: "TAF2", name: "Zeitvariable Tarife", beschreibung: "Mehrere Tarifstufen nach Tageszeit (HT/NT)." },
  { id: "TAF3", name: "Lastvariable Tarife", beschreibung: "Tarifstufen nach gemessener Last." },
  { id: "TAF4", name: "Verbrauchsvariable Tarife", beschreibung: "Tarifstufen nach kumuliertem Verbrauch." },
  { id: "TAF5", name: "Ereignisvariable Tarife", beschreibung: "Tarifumschaltung durch externes Signal." },
  { id: "TAF6", name: "Ablesung im Bedarfsfall", beschreibung: "Abruf aktueller Messwerte auf Anforderung." },
  {
    id: "TAF7",
    name: "Zählerstandsgangmessung",
    beschreibung: "Zählerstände im 15-Minuten-Raster (Standard-Arbeitspferd).",
  },
  { id: "TAF8", name: "Erfassung von Extremwerten", beschreibung: "Maximalwerte der Leistung." },
  { id: "TAF9", name: "Abruf Ist-Einspeisung", beschreibung: "Ist-Einspeisung einer Erzeugungsanlage." },
  { id: "TAF10", name: "Abruf Netzzustandsdaten", beschreibung: "Spannung/Frequenz für Netzbetreiber." },
  {
    id: "TAF14",
    name: "Hochfrequente Messwertbereitstellung",
    beschreibung: "Minütliche (bis ~Sekunden-)Werte für Mehrwertdienste/HEMS.",
  },
];

// =============================================================================
//  HTTP-Client mit Digest-Auth und Cookie-Jar (für HAN-TLS-Verbindungen).
// =============================================================================
interface HttpAntwort {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

class HanSession {
  private cookies = new Map<string, string>();
  private realm = "";
  private nonce = "";
  private qop = "";
  private opaque = "";
  private algorithm = "MD5";
  private nc = 0;

  constructor(
    private host: string,
    private port: number,
    private user: string,
    private password: string,
    private rejectUnauthorized: boolean,
    private timeoutMs: number,
  ) {}

  private cookieHeader(): string {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  private saveCookies(setCookie: string | string[] | undefined): void {
    if (!setCookie) return;
    const arr = Array.isArray(setCookie) ? setCookie : [setCookie];
    for (const c of arr) {
      const first = c.split(";")[0];
      const eq = first.indexOf("=");
      if (eq > 0) this.cookies.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
    }
  }

  // Zerlegt eine "WWW-Authenticate: Digest ..."-Antwort in ihre Parameter.
  private parseChallenge(header: string): void {
    const inner = header.replace(/^Digest\s+/i, "");
    const muster = /(\w+)=(?:"([^"]*)"|([^,]*))/g;
    let treffer: RegExpExecArray | null;
    while ((treffer = muster.exec(inner)) !== null) {
      const key = treffer[1].toLowerCase();
      const val = treffer[2] ?? treffer[3] ?? "";
      if (key === "realm") {
        this.realm = val;
      } else if (key === "nonce") {
        this.nonce = val;
      } else if (key === "qop") {
        this.qop = val.split(",")[0].trim();
      } else if (key === "opaque") {
        this.opaque = val;
      } else if (key === "algorithm") {
        this.algorithm = val;
      }
    }
  }

  private md5(s: string): string {
    return crypto.createHash("md5").update(s).digest("hex");
  }

  // Baut den Authorization-Header gemäß RFC 7616 (qop=auth, MD5/MD5-sess).
  private buildAuth(method: string, uri: string): string {
    this.nc += 1;
    const ncHex = this.nc.toString(16).padStart(8, "0");
    const cnonce = crypto.randomBytes(8).toString("hex");
    let ha1 = this.md5(`${this.user}:${this.realm}:${this.password}`);
    if (/MD5-sess/i.test(this.algorithm)) ha1 = this.md5(`${ha1}:${this.nonce}:${cnonce}`);
    const ha2 = this.md5(`${method}:${uri}`);
    let response: string;
    const teile: string[] = [
      `username="${this.user}"`,
      `realm="${this.realm}"`,
      `nonce="${this.nonce}"`,
      `uri="${uri}"`,
      `algorithm=${this.algorithm}`,
    ];

    if (this.qop) {
      response = this.md5(`${ha1}:${this.nonce}:${ncHex}:${cnonce}:${this.qop}:${ha2}`);
      teile.push(`qop=${this.qop}`, `nc=${ncHex}`, `cnonce="${cnonce}"`);
    } else {
      response = this.md5(`${ha1}:${this.nonce}:${ha2}`);
    }

    teile.push(`response="${response}"`);
    if (this.opaque) teile.push(`opaque="${this.opaque}"`);
    return "Digest " + teile.join(", ");
  }

  private einRequest(
    method: string,
    uri: string,
    auth: string | null,
    body: string | null,
    contentType: string,
  ): Promise<HttpAntwort> {
    return new Promise((resolve, reject) => {
      const headers: Record<string, string> = { Connection: "close", Accept: "*/*" };
      if (this.cookies.size) headers["Cookie"] = this.cookieHeader();
      if (auth) headers["Authorization"] = auth;
      if (body != null) {
        headers["Content-Type"] = contentType;
        headers["Content-Length"] = String(Buffer.byteLength(body));
      }

      const req = https.request(
        {
          host: this.host,
          port: this.port,
          method,
          path: uri,
          rejectUnauthorized: this.rejectUnauthorized,
          headers,
          timeout: this.timeoutMs,
        },
        (res) => {
          this.saveCookies(res.headers["set-cookie"]);
          let data = "";
          res.setEncoding("utf8");
          res.on("data", (c) => {
            data += c;
          });
          res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: data }));
          res.on("error", reject);
        },
      );

      req.on("timeout", () => {
        req.destroy(new Error("Zeitüberschreitung"));
      });
      req.on("error", reject);
      if (body != null) req.write(body);
      req.end();
    });
  }

  // Führt einen Request aus und beantwortet eine 401-Digest-Challenge genau einmal.
  async request(
    method: string,
    uri: string,
    body: string | null = null,
    contentType = "application/x-www-form-urlencoded",
  ): Promise<HttpAntwort> {
    // Wenn bereits eine Challenge bekannt ist, direkt mit Auth senden.
    let auth = this.nonce ? this.buildAuth(method, uri) : null;
    let res = await this.einRequest(method, uri, auth, body, contentType);
    if (res.status === 401) {
      const angebot = res.headers["www-authenticate"];
      const waStr = Array.isArray(angebot) ? (angebot.find((h) => /digest/i.test(h)) ?? angebot[0]) : angebot;
      if (!waStr || !/digest/i.test(waStr)) {
        throw new Error(
          "Authentifizierung erforderlich, aber keine Digest-Challenge erhalten (Benutzer/Passwort prüfen)",
        );
      }

      this.parseChallenge(waStr);
      auth = this.buildAuth(method, uri);
      res = await this.einRequest(method, uri, auth, body, contentType);
    }

    return res;
  }
}

// --- HTML-Hilfen (PPC) ------------------------------------------------------
// Extrahiert das CSRF-Token (<input ... name="tkn" ... value="...">). PPC rotiert
// das Token je Antwort; es muss im nächsten POST mitgeschickt werden.
function extractToken(html: string): string | null {
  const m =
    html.match(/name=["']tkn["'][^>]*value=["']([^"']+)["']/i) ||
    html.match(/value=["']([^"']+)["'][^>]*name=["']tkn["']/i);
  return m ? m[1] : null;
}

// Extrahiert die Zähler-Auswahl (<select name="mid"><option value="ID">Name</option>).
function extractMeterOptions(html: string): Array<{ id: string; name: string }> {
  const out: Array<{ id: string; name: string }> = [];
  const sel = html.match(/<select[^>]*name=["']mid["'][^>]*>([\s\S]*?)<\/select>/i);
  const scope = sel ? sel[1] : html;
  const muster = /<option[^>]*value=["']([^"']+)["'][^>]*>([\s\S]*?)<\/option>/gi;
  let treffer: RegExpExecArray | null;
  while ((treffer = muster.exec(scope)) !== null) {
    const id = treffer[1].trim();
    if (!id) continue;
    const name = treffer[2]
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    out.push({ id, name: name || id });
  }

  return out;
}

const htmlDecode = (s: string): string =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();

// Zerlegt eine HTML-Tabelle in Zeilen aus Zellen-Texten.
function tableRows(html: string): string[][] {
  const rows: string[][] = [];
  const reRow = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let treffer: RegExpExecArray | null;
  while ((treffer = reRow.exec(html)) !== null) {
    const cells: string[] = [];
    const reCell = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let c: RegExpExecArray | null;
    while ((c = reCell.exec(treffer[1])) !== null) cells.push(htmlDecode(c[1].replace(/<[^>]+>/g, " ")));
    if (cells.length) rows.push(cells);
  }

  return rows;
}

const OBIS_RE = /\b(\d+-\d+:\d+\.\d+\.\d+(?:\*\d+)?)\b/;

// "12.345,67" (deutsch) und "12345.67": Ohne Komma ist ein einzelner Punkt das Dezimalzeichen.
export const toNum = (s: string): number | null => {
  const z = String(s).replace(/[^\d.,\-]/g, "");
  if (!/\d/.test(z)) return null;
  const n = Number(
    z.includes(",") ? z.replace(/\./g, "").replace(",", ".") : z.split(".").length > 2 ? z.replace(/\./g, "") : z,
  );
  return Number.isFinite(n) ? n : null;
};

const kwh = (r: SmgwReading): number => (r.unit.toLowerCase() === "wh" ? r.value! / 1000 : r.value!);

const watt = (r: SmgwReading | undefined): number =>
  r?.value == null ? 0 : r.unit.toLowerCase() === "kw" ? r.value * 1000 : r.value;

// Parst OBIS-Messwerte aus einer HTML-Messwerttabelle (tolerant gegenüber
// unterschiedlicher Spaltenanordnung der Hersteller).
function parseReadingsHtml(html: string): SmgwReading[] {
  const out: SmgwReading[] = [];
  const seen = new Set<string>();
  for (const cells of tableRows(html)) {
    const joined = cells.join(" ");
    const treffer = joined.match(OBIS_RE);
    if (!treffer) continue;
    const obis = treffer[1];
    // Wert + Einheit: erste Zelle, die eine Zahl mit optionaler Einheit enthält.
    let rawValue = "";
    let unit = obisInfo(obis).unit;
    let timestamp: string | undefined;
    for (const cell of cells) {
      if (OBIS_RE.test(cell)) continue;
      const vm = cell.match(/(-?\d[\d.]*,?\d*)\s*(kWh|Wh|kvarh|varh|kW|W|V|A|Hz|°C)?/i);
      if (vm && rawValue === "") {
        rawValue = vm[1];
        if (vm[2]) unit = vm[2];
      }
      if (/\d{2}[.:]\d{2}/.test(cell) && /\d{4}|\d{2}\.\d{2}\./.test(cell)) timestamp = cell;
    }

    const key = obis + "|" + rawValue;
    if (seen.has(key)) continue;
    seen.add(key);
    const info = obisInfo(obis);
    out.push({ obis, label: info.label, value: toNum(rawValue), rawValue, unit: unit || info.unit, timestamp });
  }

  return out;
}

// Erkennt TAF-Nennungen im Rohtext (z. B. "TAF7", "TAF-14", "TAF 2").
function erkenneTafs(text: string): string[] {
  const out = new Set<string>();
  const re = /TAF[\s-]?(\d{1,2})/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) out.add("TAF" + m[1]);
  return [...out];
}

// =============================================================================
//  Varianten-Reader
// =============================================================================

// PPC / EMH CASA: HTML-CGI-Flow mit rotierendem CSRF-Token.
async function readPpc(cfg: SmgwConfig): Promise<SmgwState> {
  const port = cfg.port ?? 443;
  const uri = cfg.path || "/cgi-bin/hanservice.cgi";
  const sitzung = new HanSession(
    cfg.host,
    port,
    cfg.user,
    cfg.password,
    cfg.rejectUnauthorized ?? false,
    cfg.timeoutMs ?? 12000,
  );

  const state: SmgwState = {
    ok: false,
    at: Date.now(),
    variant: "ppc",
    meters: [],
    tafs: [],
    profiles: [],
    logEntries: [],
  };

  // 1) Startseite holen (Digest-Login + Session-Cookie + erstes Token).
  const start = await sitzung.request("GET", uri);
  if (start.status !== 200) throw new Error(`HAN-Startseite: HTTP ${start.status}`);
  let token = extractToken(start.body);
  state.rawPreview = start.body.slice(0, 2000);

  // 2) Zählerliste anfordern (action=meterform).
  if (!token) {
    // Manche Firmwares liefern das Formular erst nach einem POST ohne Token.
    const r0 = await sitzung.request("POST", uri, "action=meterform");
    token = extractToken(r0.body);
    state.rawPreview = r0.body.slice(0, 2000);
    if (r0.status === 200) parseMeterform(r0.body, state);
  }

  let meterForm = "";
  if (token) {
    const r1 = await sitzung.request("POST", uri, `tkn=${encodeURIComponent(token)}&action=meterform`);
    meterForm = r1.body;
    token = extractToken(r1.body) ?? token;
    parseMeterform(r1.body, state);
  }

  // 3) Für jeden Zähler das Messwertprofil holen (action=showMeterProfile&mid=...).
  const meterOpts = extractMeterOptions(meterForm);
  for (const zaehler of meterOpts) {
    try {
      const body = `tkn=${encodeURIComponent(token ?? "")}&action=showMeterProfile&mid=${encodeURIComponent(zaehler.id)}`;
      const r2 = await sitzung.request("POST", uri, body);
      token = extractToken(r2.body) ?? token;
      const readings = parseReadingsHtml(r2.body);
      for (const t of erkenneTafs(r2.body)) if (!state.tafs.includes(t)) state.tafs.push(t);
      state.meters.push({ meterId: zaehler.id, name: zaehler.name, readings });
      if (!state.rawPreview || state.rawPreview.length < 400) state.rawPreview = r2.body.slice(0, 2000);
    } catch {
      /* einzelnen Zähler überspringen */
    }
  }

  // Falls keine Zählerliste geparst wurde, wenigstens die Startseite nach OBIS
  // durchsuchen (einige Gateways zeigen Werte direkt auf der Übersicht).
  if (state.meters.length === 0) {
    const readings = parseReadingsHtml(meterForm || start.body);
    if (readings.length) state.meters.push({ meterId: "Zähler", readings });
  }

  for (const t of erkenneTafs(meterForm + start.body)) if (!state.tafs.includes(t)) state.tafs.push(t);
  finalisiere(state);
  state.ok = true;
  return state;
}

// Wertet die meterform-/Übersichtsseite nach Gerätedaten (Systemzeit, Geräte-ID,
// Profile) aus.
function parseMeterform(html: string, state: SmgwState): void {
  const zeit = html.match(/(\d{2}\.\d{2}\.\d{4}[ ,]+\d{2}:\d{2}(?::\d{2})?)/);
  if (zeit && !state.gatewayTime) state.gatewayTime = zeit[1].replace(",", "");
  const dev = html.match(/(?:Ger[äa]te?-?(?:ID|Nummer)|Device[- ]?ID)[:\s]*<[^>]*>?\s*([A-Z0-9 ._-]{6,})/i);
  if (dev && !state.deviceId) state.deviceId = htmlDecode(dev[1]);
  // Profile/Auswertungsprofile grob erfassen (für TAF-Hinweise).
  const reProf = /(Auswertungsprofil|Kommunikationsprofil|Tarifprofil|Messprofil)[^<]{0,80}/gi;
  let treffer: RegExpExecArray | null;
  while ((treffer = reProf.exec(html)) !== null) {
    const txt = htmlDecode(treffer[0]);
    if (txt && !state.profiles.includes(txt)) state.profiles.push(txt);
  }
}

// Theben CONEXA 3.0: JSON-M2M-Schnittstelle.
async function readTheben(cfg: SmgwConfig): Promise<SmgwState> {
  const port = cfg.port ?? 443;
  const uri = cfg.path || "/smgw/m2m/";
  const sitzung = new HanSession(
    cfg.host,
    port,
    cfg.user,
    cfg.password,
    cfg.rejectUnauthorized ?? false,
    cfg.timeoutMs ?? 12000,
  );

  const state: SmgwState = {
    ok: false,
    at: Date.now(),
    variant: "theben",
    meters: [],
    tafs: [],
    profiles: [],
    logEntries: [],
  };

  const post = async (obj: unknown): Promise<any> => {
    const r = await sitzung.request("POST", uri, JSON.stringify(obj), "application/json");
    if (r.status !== 200) throw new Error(`m2m HTTP ${r.status}`);
    try {
      return JSON.parse(r.body);
    } catch {
      throw new Error("m2m: ungültige JSON-Antwort");
    }
  };

  // 1) Nutzer-/Gerätedaten holen (usage-point-ids).
  const info = await post({ method: "user-info" });
  state.rawPreview = JSON.stringify(info).slice(0, 2000);
  if (info?.["system-time"]) state.gatewayTime = String(info["system-time"]);
  if (info?.["device-id"]) state.deviceId = String(info["device-id"]);
  const ups: string[] = [];
  const upList = info?.["usage-points"] ?? info?.["usage-point-ids"] ?? info?.["usagePoints"];
  if (Array.isArray(upList)) {
    for (const u of upList) ups.push(typeof u === "string" ? u : (u?.id ?? u?.["usage-point-id"]));
  } else if (info?.["usage-point-id"]) {
    ups.push(String(info["usage-point-id"]));
  }

  // 2) Letzte Messwerte je Usage-Point lesen.
  for (const verbrauchsstelle of ups.filter(Boolean)) {
    try {
      const messwerte = await post({
        method: "readings",
        database: "origin",
        "usage-point-id": verbrauchsstelle,
        "last-reading": "true",
      });
      const readings: SmgwReading[] = [];
      const channels = messwerte?.readings?.channels ?? messwerte?.channels ?? [];
      for (const kanal of Array.isArray(channels) ? channels : []) {
        const obis = String(kanal.obis ?? kanal.id ?? kanal.name ?? "");
        const info2 = obisInfo(obis);
        const valArr =
          kanal.readings ??
          kanal.values ??
          (kanal.value != null ? [{ value: kanal.value, timestamp: kanal.timestamp }] : []);
        const last = Array.isArray(valArr) ? valArr[valArr.length - 1] : valArr;
        const rawValue = String(last?.value ?? "");
        readings.push({
          obis,
          label: info2.label,
          value: toNum(rawValue),
          rawValue,
          unit: kanal.unit ?? info2.unit,
          timestamp: last?.timestamp,
        });
      }

      state.meters.push({ meterId: verbrauchsstelle, readings });
      for (const t of erkenneTafs(JSON.stringify(messwerte))) if (!state.tafs.includes(t)) state.tafs.push(t);
    } catch {
      /* Usage-Point überspringen */
    }
  }

  for (const t of erkenneTafs(JSON.stringify(info))) if (!state.tafs.includes(t)) state.tafs.push(t);
  finalisiere(state);
  state.ok = true;
  return state;
}

// Generisch: ein GET-Endpunkt liefert BSI-XML (OBIS) oder JSON.
async function readGeneric(cfg: SmgwConfig): Promise<SmgwState> {
  const port = cfg.port ?? 443;
  const uri = cfg.path || "/";
  const sitzung = new HanSession(
    cfg.host,
    port,
    cfg.user,
    cfg.password,
    cfg.rejectUnauthorized ?? false,
    cfg.timeoutMs ?? 12000,
  );

  const state: SmgwState = {
    ok: false,
    at: Date.now(),
    variant: "generic",
    meters: [],
    tafs: [],
    profiles: [],
    logEntries: [],
  };

  const httpAntwort = await sitzung.request("GET", uri);
  if (httpAntwort.status !== 200) throw new Error(`HTTP ${httpAntwort.status}`);
  state.rawPreview = httpAntwort.body.slice(0, 2000);
  const readings = parseXmlOrJson(httpAntwort.body);
  if (readings.length) state.meters.push({ meterId: "Zähler", readings });
  for (const t of erkenneTafs(httpAntwort.body)) if (!state.tafs.includes(t)) state.tafs.push(t);
  finalisiere(state);
  state.ok = true;
  return state;
}

// Parst OBIS-Werte aus BSI-XML (<tns:...>) oder aus beliebigem JSON/Text.
function parseXmlOrJson(body: string): SmgwReading[] {
  const out: SmgwReading[] = [];
  const seen = new Set<string>();
  // XML: Blöcke mit OBIS + value + unit (sehr tolerant über Tag-Namen hinweg).
  const reBlock = /(\d+-\d+:\d+\.\d+\.\d+(?:\*\d+)?)[\s\S]{0,400}?/g;
  let zeilentreffer: RegExpExecArray | null;
  while ((zeilentreffer = reBlock.exec(body)) !== null) {
    const obis = zeilentreffer[1];
    const tail = body.slice(zeilentreffer.index, zeilentreffer.index + 400);
    const werttreffer = tail.match(/>\s*(-?\d[\d.]*,?\d*)\s*</) || tail.match(/value["'>:\s]+(-?\d[\d.]*,?\d*)/i);
    const einheittreffer = tail.match(/unit["'>:\s]+([A-Za-z°]+)/i) || tail.match(/>\s*(kWh|Wh|W|V|A|Hz)\s*</i);
    const rawValue = werttreffer ? werttreffer[1] : "";
    const key = obis + "|" + rawValue;
    if (seen.has(key)) continue;
    seen.add(key);
    const info = obisInfo(obis);
    out.push({
      obis,
      label: info.label,
      value: toNum(rawValue),
      rawValue,
      unit: einheittreffer ? einheittreffer[1] : info.unit,
      timestamp: undefined,
    });
  }

  return out;
}

// Leitet aus allen OBIS-Werten die Kernkennwerte ab (Bezug/Einspeisung/Leistung).
function finalisiere(state: SmgwState): void {
  const alle: SmgwReading[] = state.meters.flatMap((m) => m.readings);
  const find = (obis: string) => alle.find((r) => r.obis.replace(/\*\d+$/, "") === obis && r.value != null);
  const bez = find("1-0:1.8.0");
  if (bez) state.bezugKwh = kwh(bez);
  const ein = find("1-0:2.8.0");
  if (ein) state.einspeisungKwh = kwh(ein);
  const messwert = find("1-0:16.7.0");
  if (messwert) {
    state.powerW = watt(messwert);
  } else {
    const pbez = find("1-0:1.7.0");
    const pein = find("1-0:2.7.0");
    if (pbez || pein) state.powerW = watt(pbez) - watt(pein);
  }
}

// =============================================================================
//  Öffentliche API
// =============================================================================
export async function readSmgwState(cfg: SmgwConfig): Promise<SmgwState> {
  if (!cfg.host) throw new Error("Keine HAN-IP/Host angegeben");
  if (!cfg.user || !cfg.password) throw new Error("Benutzer und Passwort erforderlich (vom Messstellenbetreiber)");
  const variant = cfg.variant ?? "ppc";
  if (variant === "theben") return readTheben(cfg);
  if (variant === "generic") return readGeneric(cfg);
  return readPpc(cfg);
}

// --- In-Memory-Zustandsspeicher je Quelle ----------------------------------
const states = new Map<string, SmgwState>();

// Letzten gelesenen Stand dieser Quelle merken. Er liegt nur im Arbeitsspeicher.
export function setSmgwState(sourceId: string, st: SmgwState): void {
  states.set(sourceId, st);
}

// Letzter gelesener Stand dieser Quelle. undefined, solange noch nichts gelesen ist.
export function getSmgwState(sourceId: string): SmgwState | undefined {
  return states.get(sourceId);
}

// Letzter gelesener Stand aller Quellen dieser Art.
export function getAllSmgwStates(): Array<SmgwState & { sourceId: string }> {
  return [...states.entries()].map(([sourceId, st]) => ({ sourceId, ...st }));
}
