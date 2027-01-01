// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Prusa 3D-Drucker über PrusaLink (lokale HTTP-API).
//
// Endpunkte:
//   /api/version  – Firmware, Hostname, API-Version
//   /api/printer  – Status + Telemetrie (Temperaturen, Achsen, Flow, Speed, Lüfter)
//   /api/job      – aktueller Druckauftrag (Fortschritt, Dateiname, Zeiten)
//
// Authentifizierung wahlweise:
//   - API-Key: Header "X-Api-Key: <key>"
//   - HTTP-Digest: Benutzer (oft "maker") + Passwort (der API-Key)

import http from "node:http";
import crypto from "node:crypto";

export interface PrusaState {
  ok: boolean;
  error?: string;
  // Drucker
  state?: string; // z.B. "PRINTING", "OPERATIONAL", "IDLE"
  tempNozzle?: number; // Düsentemperatur
  tempNozzleTarget?: number;
  tempBed?: number; // Betttemperatur
  tempBedTarget?: number;
  axisX?: number;
  axisY?: number;
  axisZ?: number;
  flow?: number; // %
  speed?: number; // %
  fanHotend?: number;
  fanPrint?: number;
  // Job
  jobAktiv?: boolean;
  jobDatei?: string; // Dateiname
  jobFortschritt?: number; // %
  jobRestzeitSek?: number; // geschätzte Restzeit
  jobDruckzeitSek?: number; // bisher gedruckt
  // Version
  firmware?: string;
  hostname?: string;
}

export interface PrusaConfig {
  host: string;
  auth: "apikey" | "digest";
  apiKey?: string;
  user?: string;
  pass?: string;
}

// Ein GET gegen PrusaLink. Bei Digest wird der 401-Challenge-Handshake
// automatisch durchgeführt.
function prusaGet(cfg: PrusaConfig, pfad: string, timeoutMs = 6000): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const baseHeaders: Record<string, string> = {};
    if (cfg.auth === "apikey" && cfg.apiKey) baseHeaders["X-Api-Key"] = cfg.apiKey;

    const anfrage = (extraHeaders: Record<string, string>, erlaubeRetry: boolean) => {
      const req = http.request(
        {
          host: cfg.host,
          port: 80,
          path: pfad,
          method: "GET",
          headers: { ...baseHeaders, ...extraHeaders },
          timeout: timeoutMs,
        },
        (res) => {
          let text = "";
          res.on("data", (c) => (text += c));
          res.on("end", () => {
            // Digest-Challenge: bei 401 mit WWW-Authenticate erneut mit Antwort senden.
            if (res.statusCode === 401 && cfg.auth === "digest" && erlaubeRetry && res.headers["www-authenticate"]) {
              try {
                const authHeader = digestAntwort(cfg, "GET", pfad, String(res.headers["www-authenticate"]));
                anfrage({ Authorization: authHeader }, false);
              } catch (e: any) {
                reject(e);
              }

              return;
            }

            resolve({ status: res.statusCode ?? 0, text: text });
          });
        },
      );

      req.on("error", (e) => reject(e));
      req.on("timeout", () => {
        req.destroy();
        reject(new Error("Zeitüberschreitung"));
      });
      req.end();
    };

    anfrage({}, true);
  });
}

// Digest-Authentifizierungs-Header aus der WWW-Authenticate-Challenge bauen.
function digestAntwort(cfg: PrusaConfig, methode: string, uri: string, challenge: string): string {
  const teile: Record<string, string> = {};
  const regex = /(\w+)=(?:"([^"]*)"|([^,]*))/g;
  let treffer: RegExpExecArray | null;
  const angaben = challenge.replace(/^Digest\s+/i, "");
  while ((treffer = regex.exec(angaben)) !== null) {
    teile[treffer[1]] = treffer[2] ?? treffer[3] ?? "";
  }
  const realm = teile.realm ?? "";
  const nonce = teile.nonce ?? "";
  const qop = teile.qop;
  const user = cfg.user ?? "maker";
  const pass = cfg.pass ?? "";
  const md5 = (s: string) => crypto.createHash("md5").update(s).digest("hex");
  const ha1 = md5(`${user}:${realm}:${pass}`);
  const ha2 = md5(`${methode}:${uri}`);
  let response: string;
  let extra = "";
  if (qop) {
    const nc = "00000001";
    const cnonce = crypto.randomBytes(8).toString("hex");
    response = md5(`${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}`);
    extra = `, qop=${qop}, nc=${nc}, cnonce="${cnonce}"`;
  } else {
    response = md5(`${ha1}:${nonce}:${ha2}`);
  }

  return `Digest username="${user}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${response}"${teile.opaque ? `, opaque="${teile.opaque}"` : ""}${extra}`;
}

function num(v: any): number | undefined {
  if (v == null) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

// Zustand und Auftrag eines 3D-Druckers lesen. Fehler stehen im Ergebnis.
export async function pollPrusa(cfg: PrusaConfig): Promise<PrusaState> {
  if (!cfg.host) return { ok: false, error: "Host fehlt" };
  try {
    const [printerRes, jobRes, versionRes] = await Promise.all([
      prusaGet(cfg, "/api/printer").catch(() => ({ status: 0, text: "" })),
      prusaGet(cfg, "/api/job").catch(() => ({ status: 0, text: "" })),
      prusaGet(cfg, "/api/version").catch(() => ({ status: 0, text: "" })),
    ]);

    if (printerRes.status === 401 || jobRes.status === 401) {
      return { ok: false, error: "Zugang abgelehnt (Auth prüfen)" };
    }
    if (printerRes.status === 0 && jobRes.status === 0) {
      return { ok: false, error: "Drucker nicht erreichbar" };
    }
    const zustand: PrusaState = { ok: true };

    // /api/printer
    try {
      const drucker = JSON.parse(printerRes.text);
      // Struktur kann variieren: temperature.tool0 / .bed (OctoPrint-Stil) oder
      // telemetry/printer-Objekt (PrusaLink v1). Tolerant lesen.
      const temp = drucker.temperature ?? {};
      zustand.tempNozzle =
        num(temp.tool0?.actual) ?? num(drucker.printer?.temp_nozzle) ?? num(drucker.telemetry?.["temp-nozzle"]);
      zustand.tempNozzleTarget = num(temp.tool0?.target) ?? num(drucker.printer?.target_nozzle);
      zustand.tempBed = num(temp.bed?.actual) ?? num(drucker.printer?.temp_bed) ?? num(drucker.telemetry?.["temp-bed"]);
      zustand.tempBedTarget = num(temp.bed?.target) ?? num(drucker.printer?.target_bed);
      zustand.axisX = num(drucker.printer?.axis_x) ?? num(drucker.telemetry?.["axis-x"]);
      zustand.axisY = num(drucker.printer?.axis_y) ?? num(drucker.telemetry?.["axis-y"]);
      zustand.axisZ =
        num(drucker.printer?.axis_z) ?? num(drucker.telemetry?.["axis-z"]) ?? num(drucker.telemetry?.["z-height"]);
      zustand.flow = num(drucker.printer?.flow) ?? num(drucker.telemetry?.flow);
      zustand.speed = num(drucker.printer?.speed) ?? num(drucker.telemetry?.["print-speed"]);
      zustand.fanHotend = num(drucker.printer?.fan_hotend);
      zustand.fanPrint = num(drucker.printer?.fan_print);
      // Status
      zustand.state = drucker.state?.text ?? drucker.printer?.state ?? drucker.state;
    } catch {
      /* printer unlesbar */
    }

    // /api/job
    try {
      if (jobRes.text && jobRes.text.trim() && jobRes.text.trim() !== "{}") {
        const auftrag = JSON.parse(jobRes.text);
        // OctoPrint-Stil: job.file.display / progress.completion / progress.printTimeLeft
        // PrusaLink v1: file.display_name / progress (0..100) / time_remaining
        const datei =
          auftrag.job?.file?.display_name ??
          auftrag.job?.file?.name ??
          auftrag.file?.display_name ??
          auftrag.file?.name;
        if (datei) {
          zustand.jobDatei = String(datei);
          zustand.jobAktiv = true;
        }
        // Fortschritt: entweder 0..1 (completion) oder 0..100 (progress)
        const compl = num(auftrag.progress?.completion);
        const prog = num(auftrag.progress) ?? num(auftrag.progress?.percentDone);
        if (compl != null) {
          zustand.jobFortschritt = Math.round(compl * 100);
        } else if (prog != null) {
          zustand.jobFortschritt = Math.round(prog);
        }

        zustand.jobRestzeitSek =
          num(auftrag.progress?.printTimeLeft) ?? num(auftrag.time_remaining) ?? num(auftrag.job?.time_remaining);
        zustand.jobDruckzeitSek =
          num(auftrag.progress?.printTime) ?? num(auftrag.time_printing) ?? num(auftrag.job?.time_printing);
        if (zustand.jobFortschritt != null || zustand.jobDatei) zustand.jobAktiv = true;
      }
    } catch {
      /* job unlesbar oder kein Job */
    }

    // /api/version
    try {
      if (versionRes.text) {
        const v = JSON.parse(versionRes.text);
        zustand.firmware = v.server ?? v.firmware ?? v.text;
        zustand.hostname = v.hostname ?? v.name;
      }
    } catch {
      /* version optional */
    }

    return zustand;
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "Abruf fehlgeschlagen" };
  }
}

// --- Zustands-Speicher je Prusa-Quelle ---
const states = new Map<string, PrusaState>();

// Letzten gelesenen Stand dieser Quelle merken. Er liegt nur im Arbeitsspeicher.
export function setPrusaState(sourceId: string, st: PrusaState): void {
  states.set(sourceId, st);
}

// Letzter gelesener Stand dieser Quelle. undefined, solange noch nichts gelesen ist.
export function getPrusaState(sourceId: string): PrusaState | undefined {
  return states.get(sourceId);
}

// Letzter gelesener Stand aller Quellen dieser Art.
export function getAllPrusaStates(): Array<PrusaState & { sourceId: string }> {
  const out: Array<PrusaState & { sourceId: string }> = [];
  for (const [sid, st] of states) out.push({ ...st, sourceId: sid });
  return out;
}
