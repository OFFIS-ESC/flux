// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Erzeugt docs/MODULE.md, docs/API.md und docs/DATENBANK.md aus dem Quellcode. Aufruf: npm run doku
// test/doku.test.ts prüft, ob sie noch zum Code passen und ob jede Datei und jede Funktion beschrieben ist.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const lies = (f: string) => readFileSync(path.join(WURZEL, f), "utf8");

const KOPF = (titel: string) =>
  `# ${titel}\n\n<!-- Automatisch erzeugt mit „npm run doku“ im Ordner server. Änderungen gehören in den Quellcode. -->\n\n`;

// Alle Quelldateien eines Ordners, relativ zum Projekt.
export const dateien = (ordner: string): string[] =>
  readdirSync(path.join(WURZEL, ordner), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((e) =>
      e.isDirectory() ? dateien(`${ordner}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${ordner}/${e.name}`] : [],
    );

// Beschreibung am Anfang einer Datei: der erste Kommentar nach den Lizenzzeilen, vor jeder anderen Zeile.
export function beschreibung(datei: string): string | null {
  const z = lies(datei).split("\n");
  let i = 0;
  while (/^(\/\/ (SPDX|Copyright)|#!)/.test(z[i] ?? "") || z[i]?.trim() === "") i++;
  const l: string[] = [];
  while (z[i]?.startsWith("//")) l.push(z[i++].slice(2).trim());
  return l.join("\n").trim() || null;
}

// Exportierte Funktionen und Klassen ohne Kommentar davor oder dahinter. Steht eine Komponente in der Datei gleichen
// Namens, genügt die Beschreibung der Datei.
export function ohneKommentar(datei: string): string[] {
  const t = lies(datei);
  const s = ts.createSourceFile(
    datei,
    t,
    ts.ScriptTarget.Latest,
    true,
    datei.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const out: string[] = [];
  for (const st of s.statements) {
    if (!ts.canHaveModifiers(st) || !ts.getModifiers(st)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    const funktion = (d: ts.VariableDeclaration) =>
      d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer));
    const namen =
      ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)
        ? [st.name?.text ?? "default"]
        : ts.isVariableStatement(st)
          ? st.declarationList.declarations.filter(funktion).map((d) => d.name.getText())
          : [];

    // Was noch in der Zeile der vorigen Anweisung steht, gehört zu dieser.
    const davor = t.slice(st.getFullStart(), st.getStart()).split("\n").slice(1).join("\n");
    const dahinter = t.slice(st.getEnd()).split("\n")[0];
    if (!/\/\/|\/\*/.test(davor + dahinter)) {
      out.push(...namen.filter((n) => n.toLowerCase() !== path.basename(datei).split(".")[0].toLowerCase()));
    }
  }

  return out;
}

const zelle = (x: string) => x.replace(/\s+/g, " ").replace(/\|/g, "\\|").replace(/</g, "&lt;").trim();

// Erster Absatz, höchstens etwa 260 Zeichen, am Satzende gekürzt.
function kurz(t: string): string {
  const a = t
    .split(/\n\s*\n/)[0]
    .replace(/\s+/g, " ")
    .replace(/^-+\s*|\s*-+$/g, "");
  if (a.length <= 260) return a;
  let o = "";
  for (const x of a.split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ„§])/)) {
    if (o && (o + x).length > 260) break;
    o += `${x} `;
  }
  return o.trim();
}

const ORDNER: Record<string, string> = {
  "server/src": "Server",
  "server/src/anlage": "Server: Gebäude und Anlagen",
  "server/src/auswertung": "Server: Auswertungen",
  "server/src/betrieb": "Server: Betrieb",
  "server/src/db": "Server: Datenbank",
  "server/src/demo": "Server: Beispielhaus",
  "server/src/geraete": "Server: Geräte",
  "server/src/homeassistant": "Server: Home Assistant",
  "server/src/mobilitaet": "Server: Mobilität",
  "server/src/netzwerk": "Server: HTTP und MQTT",
  "server/src/nutzer": "Server: Nutzer und Nachrichten",
  "server/src/poller": "Server: Abfrage und Bilanz",
  "server/src/quellen": "Server: Quellen und Zuordnung",
  "server/src/regeln": "Server: Regeln und Urlaub",
  "server/src/routen": "Server: Schnittstellen",
  "server/src/sauger": "Server: Saugroboter",
  "server/src/strom": "Server: Strom",
  "server/src/systeme": "Server: andere Systeme",
  "server/src/waerme": "Server: Wärme",
  "server/src/gemeinsam/anlage": "Gemeinsam: Gebäude und Anlagen",
  "server/src/gemeinsam/sauger": "Gemeinsam: Saugroboter",
  "server/src/gemeinsam/systeme": "Gemeinsam: andere Systeme",
  "web/src": "Oberfläche",
  "web/src/anlage": "Oberfläche: Gebäude und Anlagen",
  "web/src/auswertung": "Oberfläche: Auswertungen",
  "web/src/betrieb": "Oberfläche: Betrieb",
  "web/src/haus": "Oberfläche: Haustechnik",
  "web/src/hilfe": "Oberfläche: Hilfe",
  "web/src/mobilitaet": "Oberfläche: Mobilität",
  "web/src/nutzer": "Oberfläche: Nutzer und Nachrichten",
  "web/src/quellen": "Oberfläche: Quellen und Senken",
  "web/src/rahmen": "Oberfläche: Menü, Anmeldung und Datenstrom",
  "web/src/regeln": "Oberfläche: Regeln und Urlaub",
  "web/src/sauger": "Oberfläche: Saugroboter",
  "web/src/start": "Oberfläche: Gesamtansicht",
  "web/src/strom": "Oberfläche: Strom",
  "web/src/systeme": "Oberfläche: andere Systeme",
  "web/src/ui": "Oberfläche: gemeinsame Bausteine",
  "web/src/waerme": "Oberfläche: Wärme",
  "web/src/waermepumpe": "Oberfläche: Wärmepumpe",
  "web/src/wasser": "Oberfläche: Wasser",
};

export function module(): string {
  const m = new Map<string, string[]>();
  for (const f of [...dateien("server/src"), ...dateien("web/src")]) {
    const o = path.posix.dirname(f);
    m.set(o, [...(m.get(o) ?? []), f]);
  }

  return (
    KOPF("Verzeichnis der Quelldateien") +
    "Wie die Teile zusammenarbeiten, steht in [ARCHITEKTUR.md](ARCHITEKTUR.md).\n" +
    [...m]
      .map(
        ([o, l]) =>
          `\n## ${ORDNER[o] ?? o}\n\n\`${o}\`, ${l.length} Dateien\n\n| Datei | Aufgabe |\n|---|---|\n${l.map((f) => `| [${path.posix.basename(f)}](../${f}) | ${zelle(kurz(beschreibung(f) ?? "–"))} |`).join("\n")}\n`,
      )
      .join("")
  );
}

interface Endpunkt {
  art: string;
  pfad: string;
  text: string;
  param: string;
}

// Textangaben eines Objekts wie { path: "…", desc: "…" }.
function texte(o: ts.ObjectLiteralExpression): Record<string, string> {
  const werte: Record<string, string> = {};
  for (const p of o.properties) {
    if (ts.isPropertyAssignment(p) && ts.isStringLiteralLike(p.initializer)) {
      werte[p.name.getText()] = p.initializer.text;
    }
  }

  return werte;
}

// Alle Endpunkte unterhalb eines Knotens.
function endpunkte(n: ts.Node): Endpunkt[] {
  if (ts.isObjectLiteralExpression(n)) {
    const { method, path: pfad, desc, params } = texte(n);
    if (pfad) return [{ art: method ?? "GET", pfad, text: desc ?? "", param: params ?? "" }];
  }
  const gefunden: Endpunkt[] = [];
  ts.forEachChild(n, (k) => void gefunden.push(...endpunkte(k)));
  return gefunden;
}

// Die Gruppen <ApiGroup title="…"> und <WriteGroup title="…"> mit ihren Endpunkten.
function apiGruppen(n: ts.Node): Array<{ titel: string; l: Endpunkt[] }> {
  if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && /^(Api|Write)Group$/.test(n.tagName.getText())) {
    const titel = n.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText() === "title");
    if (titel && ts.isJsxAttribute(titel) && titel.initializer && ts.isStringLiteral(titel.initializer)) {
      return [{ titel: titel.initializer.text, l: endpunkte(n) }];
    }
  }

  const gefunden: Array<{ titel: string; l: Endpunkt[] }> = [];
  ts.forEachChild(n, (k) => void gefunden.push(...apiGruppen(k)));
  return gefunden;
}

// Quelle ist die Seite „API-Endpunkte“ in FLUX. Dass sie vollständig ist, prüft test/hilfe.test.ts.
export function api(): string {
  const datei = "web/src/hilfe/HilfeApiPage.tsx";
  const gruppen = apiGruppen(ts.createSourceFile(datei, lies(datei), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));

  const tabelle = (l: (typeof gruppen)[number]["l"]) =>
    `| Adresse | Zweck |\n|---|---|\n${l.map((e) => `| \`${e.art} ${e.pfad}\` | ${zelle(e.text)}${e.param ? ` Parameter: \`${zelle(e.param)}\`` : ""} |`).join("\n")}\n`;
  return (
    KOPF("Schnittstellen (API)") +
    "Alle Antworten sind JSON, außer wo es anders dabeisteht. Mit eingeschaltetem Zugriffsschutz braucht jede Anfrage eine Anmeldung oder einen Schlüssel, siehe Handbuch. Für Regeln, die von außen ausgelöst werden, gibt es eine Anleitung unter Einstellungen, Automatisierung.\n\nNeue Adressen gehören in `web/src/hilfe/HilfeApiPage.tsx`, von dort kommen diese Tabellen.\n" +
    gruppen.map((g) => `\n## ${g.titel}\n\n${tabelle(g.l)}`).join("")
  );
}

// Wofür ist die Tabelle da? Neue Tabellen hier eintragen, sonst bricht die Erzeugung ab.
const TABELLEN: Array<[string, Record<string, string>]> = [
  [
    "Einstellungen und Merker",
    {
      settings:
        "Alle Einstellungen, meist als JSON unter einem Schlüssel: Quellen (`sourcesConfig`), Senken (`sinks`), Regeln (`automationRules`), Anlagenmodell (`anlage`), Tarife je Zeitraum (`stromtarifPerioden` …). Enthält Zugangsdaten.",
      resets:
        "Zahlen, die einen Neustart überstehen müssen, vor allem Zählerstände zu Beginn des Tages und der Viertelstunde.",
      sauger_reinigungen: "Jede Fahrt eines Saugroboters mit Fläche, Dauer, Art und Räumen.",
      bauplan: "Hintergrundbilder für den Grundriss.",
      wp_profile: "Gespeicherte Einstellungen der Wärmepumpe.",
      wp_schedule: "Wochenplan der Wärmepumpe.",
    },
  ],
  [
    "Strombilanz",
    {
      viertelstunden: "Energie des Hauses je Viertelstunde. Grundlage fast aller Auswertungen.",
      history: "Abgeschlossene Tage. Lässt sich aus `viertelstunden` neu berechnen.",
      consumer_viertelstunden: "Verbrauch einzelner Geräte. Einspeisung eines Geräts steht unter `<id>::feedin`.",
      pv_viertelstunden: "Ertrag je PV-Anlage.",
      sharing_viertelstunden: "Netzbezug der Abnehmer beim Energy Sharing nach § 42c EnWG.",
      drosselungen: "Drosselungen der Wechselrichter.",
    },
  ],
  [
    "Wärme, Brennstoff und Wasser",
    {
      waerme_viertelstunden: "Wärmemengenzähler.",
      brennstoff_viertelstunden: "Verbrauch von Gas, Öl, Pellets, Fernwärme und anderen Brennstoffen.",
      brennstoff_stand: "Letzter Stand je Zähler, damit ein Neustart keine Lücke lässt.",
      brennstoff_ablesung: "Von Hand abgelesene Stände.",
      brennstoff_lieferung: "Lieferungen mit Rechnungsbetrag.",
      wasser_viertelstunden: "Wasserverbrauch.",
      wasser_zaehler: "Stände des Wasserzählers.",
      warmwasser_data: "Temperaturen des Hauptspeichers.",
      warmwasser_weitere: "Temperaturen weiterer Speicher.",
      wp_kpi_tag: "Tageskennzahlen der Haupt-Wärmepumpe.",
      wp_kpi_weitere: "Dieselben Kennzahlen für weitere Wärmepumpen.",
    },
  ],
  [
    "Messreihen von Geräten",
    {
      device_data:
        "Messwerte aller Geräte, auch der Wärmepumpe. Geschrieben wird bei Änderung und mindestens alle fünf Minuten.",
      device_power: "Elektrische Leistung, getrennt gespeichert, weil sie sich ständig ändert.",
      wp_data: "Frühere Ablage der Wärmepumpe. Wird beim Start nach `device_data` übernommen.",
      wp_power: "Frühere Ablage der Leistung. Wird beim Start nach `device_power` übernommen.",
      fuel_log: "Spritpreise.",
      vehicle_pos: "Standorte des Fahrzeugs, nur wenn der Nutzer das einschaltet.",
    },
  ],
  [
    "Daten aus dem Internet",
    {
      spotpreise: "Börsenpreise je Tag.",
      wetter_stunde: "Wetter je Stunde. Neue Vorhersagen überschreiben alte.",
      pv_prognose: "Ertragsprognosen mit allen früheren Ständen.",
      co2_log: "CO₂ je Viertelstunde, verursacht und vermieden.",
    },
  ],
  [
    "Protokolle",
    {
      logs: "Meldungen des Servers.",
      rule_log: "Was die Regeln getan haben.",
      heisha_log: "Befehle an die Wärmepumpe.",
      eebus_logs: "Vorgaben des Netzbetreibers und was FLUX daraus gemacht hat.",
      push_log: "Verschickte Nachrichten.",
      access_log: "Ereignisse der Zugangskontrolle.",
      anomalie_log: "Erkannte Auffälligkeiten.",
      anomalie_feedback: "Rückmeldungen dazu.",
    },
  ],
];

export function datenbank(): string {
  const sql = new Map<string, string>();
  for (const f of dateien("server/src")) {
    for (const m of lies(f).matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\n\s*\)(?:;|`)/g)) {
      sql.set(m[1], m[2]);
    }
  }

  const beschrieben = TABELLEN.flatMap(([, t]) => Object.keys(t));
  const fehlt = [...sql.keys()].filter((t) => !beschrieben.includes(t));
  const zuViel = beschrieben.filter((t) => !sql.has(t));
  if (fehlt.length || zuViel.length) {
    throw new Error(
      `Tabellen in server/doku/erzeuge.ts ergänzen: ${fehlt.join(", ") || "–"}, entfernen: ${zuViel.join(", ") || "–"}`,
    );
  }

  const block = (t: string) => {
    const z = sql
      .get(t)!
      .split("\n")
      .filter((x) => x.trim());
    const ein = Math.min(...z.map((x) => x.match(/^ */)![0].length));
    return `\`\`\`sql\n${z.map((x) => x.slice(ein)).join("\n")}\n\`\`\`\n`;
  };

  return (
    KOPF("Datenbank") +
    `FLUX speichert alles in einer einzigen SQLite-Datei. Zugriff hat nur der Server, die Abfragen stehen in \`server/src/db/\`, andere Dateien binden ausschließlich \`server/src/db.ts\` ein. Angelegt und erweitert werden die Tabellen beim Start in \`server/src/db/verbindung.ts\`.

## Regeln

- **Zeiten** stehen in Ortszeit, ohne Zeitzone: \`2027-01-01T14:15\`. Nur die Protokolle und Abrufzeitpunkte nutzen UTC.
- **Viertelstunden tragen ihr Ende.** \`T00:15\` ist die erste eines Tages, die letzte trägt \`T00:00\` des Folgetags. Die Grenzen eines Tages liefert \`dayBounds()\`, nie selbst zusammensetzen.
- **Zeitumstellung:** Im Herbst kommt eine Stunde doppelt vor. Die zweite wird zur ersten addiert (\`zugabe\`), der Tag hat dann trotzdem 96 Einträge.
- **Einheiten:** Energie in kWh, Leistung in W, Wasser in Litern, Zählerstände von Wasser in m³, Geld in Euro, Börsenpreise in ct/kWh.
- **Kennungen:** \`source\`, \`source_id\` und \`consumer\` sind die Kennung der Quelle, nie ihr Name.
- **Ändern:** Neue Spalten per \`ALTER TABLE\` nachrüsten, wie es \`verbindung.ts\` vormacht. Vorhandene Spalten behalten Namen und Bedeutung, denn nach einem gescheiterten Update läuft wieder die alte Version mit derselben Datei.
- **Sicherung:** Tabellen mit Messwerten gehören in \`server/src/betrieb/dataexport.ts\`.
` +
    TABELLEN.map(
      ([g, t]) =>
        `\n## ${g}\n${Object.entries(t)
          .map(([n, x]) => `\n### ${n}\n\n${x}\n\n${block(n)}`)
          .join("")}`,
    ).join("")
  );
}

export const DOKUMENTE: Record<string, () => string> = {
  "docs/MODULE.md": module,
  "docs/API.md": api,
  "docs/DATENBANK.md": datenbank,
};

export const gespeichert = (f: string): string => {
  try {
    return lies(f).replace(/\r\n/g, "\n");
  } catch {
    return "";
  }
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(path.join(WURZEL, "docs"), { recursive: true });
  for (const [f, t] of Object.entries(DOKUMENTE)) {
    writeFileSync(path.join(WURZEL, f), t());
    console.log(f);
  }
}
