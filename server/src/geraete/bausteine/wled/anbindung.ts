// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// LED-Streifen mit WLED lesen und schalten, über dessen JSON-Schnittstelle (https://kno.wled.ge/interfaces/json-api).
import { httpGetJson } from "../../../netzwerk/httpClient.js";
import type { Anbindung, Geraet } from "../anbindung.js";

const adresse = (geraet: Geraet, pfad: string) => {
  const ziel = geraet
    .text("wledAdresse")
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
  if (!ziel) throw new Error("Die Adresse fehlt.");
  return `http://${ziel}/json/${pfad}`;
};

const anbindung: Anbindung = {
  async lies(geraet) {
    const zeit = { timeoutMs: geraet.quelle.timeoutMs, noCache: true }; // sonst käme nach dem Schalten der alte Stand
    const licht = await httpGetJson(adresse(geraet, "state"), zeit);
    const info = await httpGetJson(adresse(geraet, "info"), zeit);
    if (typeof licht?.on !== "boolean") throw new Error("Unter dieser Adresse antwortet kein WLED.");
    const strom = Number(info?.leds?.pwr); // geschätzt, 0 ohne Strombegrenzung in WLED
    return {
      an: licht.on,
      helligkeit: Math.round((Number(licht.bri) / 255) * 100),
      strom: strom > 0 ? strom : undefined,
    };
  },
  async schalte(geraet, befehl, wert) {
    const soll = befehl === "an" ? { on: wert } : { on: true, bri: Math.round((Number(wert) / 100) * 255) };
    const antwort = await fetch(adresse(geraet, "state"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(soll),
      signal: AbortSignal.timeout(5000),
    });
    if (!antwort.ok) throw new Error(`WLED antwortet mit ${antwort.status}.`);
  },
};

export default anbindung;
