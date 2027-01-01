// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Andere Hauszentralen (Home Assistant, ioBroker, openHAB): Namen und die Schreibweise ihrer Werte.
//
// Im Feld jsonPath einer Quelle steht die Kennung eines Werts, auch als Summe oder Differenz. Bei
// ioBroker enthalten Kennungen selbst Minuszeichen und Rauten, in Rechnungen stehen sie deshalb in
// eckigen Klammern: [shelly.0.a.Power] - [shelly.0.b.Power].
// Diese Datei ist in Server und Oberfläche gleich, test/systeme.test.ts prüft das.

export type SystemArt = "homeassistant" | "iobroker" | "openhab";
export const SYSTEME: SystemArt[] = ["homeassistant", "iobroker", "openhab"];

export const SYSTEMNAME: Record<SystemArt, string> = {
  homeassistant: "Home Assistant",
  iobroker: "ioBroker",
  openhab: "openHAB",
};

// So heißt ein einzelner Wert dort.
export const WERTNAME: Record<SystemArt, string> = {
  homeassistant: "Entität",
  iobroker: "Datenpunkt",
  openhab: "Item",
};

export const WERTBEISPIEL: Record<SystemArt, string> = {
  homeassistant: "sensor.stromzaehler_leistung",
  iobroker: "sonoff.0.Zaehler.Leistung",
  openhab: "Stromzaehler_Leistung",
};

// Kommt die Anbindung (connection oder hubTyp) von einer anderen Hauszentrale?
export const istSystem = (x: unknown): x is SystemArt => SYSTEME.includes(x as SystemArt);

export interface Teil {
  vz: 1 | -1;
  id: string;
  attribut?: string;
}

const EINZELN: Record<SystemArt, RegExp> = {
  homeassistant: /([+-]?)\s*([a-z_]+\.[a-z0-9_]+)(?:#(\w+))?/g,
  openhab: /([+-]?)\s*([A-Za-z_]\w*)/g,
  iobroker: /([+-]?)\s*\[([^\][*?"'`,;<>\\]+)\]/g,
};

const GANZ: Record<SystemArt, RegExp> = {
  homeassistant: /^-?\s*[a-z_]+\.[a-z0-9_]+(#\w+)?(\s*[+-]\s*[a-z_]+\.[a-z0-9_]+(#\w+)?)*$/,
  openhab: /^-?\s*[A-Za-z_]\w*(\s*[+-]\s*[A-Za-z_]\w*)*$/,
  iobroker: /^-?\s*\[[^\][*?"'`,;<>\\]+\](\s*[+-]\s*\[[^\][*?"'`,;<>\\]+\])*$/,
};

// Ausdruck wie „sensor.a - sensor.b“ in seine Werte zerlegen. Wirft bei allem anderen.
export function zerlege(ausdruck: string, art: SystemArt = "homeassistant"): Teil[] {
  const rest = ausdruck.trim();
  if (
    art === "iobroker" &&
    !rest.includes("[") &&
    !/\s[+-]\s/.test(rest) &&
    /^[^\s\][*?"'`,;<>\\]+(\.[^\][*?"'`,;<>\\]+)+$/.test(rest)
  ) {
    return [{ vz: 1, id: rest }];
  }

  if (!GANZ[art].test(rest)) {
    throw new Error(
      rest
        ? `„${ausdruck}“ ist ${art === "homeassistant" ? "keine" : "kein"} ${WERTNAME[art]}. Beispiel: ${WERTBEISPIEL[art]}`
        : `Es ist noch ${art === "homeassistant" ? "keine" : "kein"} ${WERTNAME[art]} ausgewählt`,
    );
  }

  return [...rest.matchAll(EINZELN[art])].map((m) => ({
    vz: m[1] === "-" ? -1 : 1,
    id: m[2].trim(),
    ...(m[3] ? { attribut: m[3] } : {}),
  }));
}

// Nur die Kennungen eines Ausdrucks, leer bei allem Ungültigen.
export const kennungen = (ausdruck: string, art: SystemArt): string[] => {
  try {
    return zerlege(ausdruck, art).map((t) => t.id);
  } catch {
    return [];
  }
};

// Summe oder Differenz in der Schreibweise des Systems.
export const rechnung = (art: SystemArt, a: string, vz: "+" | "-", b: string): string =>
  art === "iobroker" ? `[${a}] ${vz} [${b}]` : `${a} ${vz} ${b}`;
