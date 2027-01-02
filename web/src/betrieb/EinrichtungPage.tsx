// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Erste Schritte: nur die Angaben, ohne die FLUX nichts anzeigen kann. Wie das Haus genau gebaut ist und wie alles
// zusammenhängt, fragt „Gebäude & Anlagen“.
// Alles wird sofort gespeichert und lässt sich später auf den eigenen Seiten ändern.

import { istSystem, SYSTEME, SYSTEMNAME, type SystemArt } from "../../../server/src/gemeinsam/systeme/ausdruck";
import { SystemLink } from "../systeme/gemeinsam";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { zahlText } from "../ui/chartUtils";
import { HausKurz } from "../anlage/AnlageHaus";
import { EntitaetFeld, haNeuLaden, type Entitaet } from "../systeme/HaEntitaet";
import { EnergieDashboard } from "../systeme/HaUebernahme";
import { type Zweck, bsArt, type Metric, type Quelle, type SourceField } from "../quellen/quellenModell";
import { Hinweisbox, Karte, Meldung, Seite, Symbol, Umschalter, Werteliste, type Rueckmeldung } from "../ui/Bausteine";
import { dfarbe, useDesign } from "../ui/design";
import { WAERME_FARBEN } from "../ui/farben";
import { Feld, Formular, TextFeld, WahlFeld, ZahlFeld } from "../ui/Formular";
import { isoLokal } from "../ui/zeitraum";
import { giltAm } from "../ui/KostenZeitraum";
import { useDemo } from "../rahmen/useVersion";
import { useAnlage } from "../anlage/anlageStand";
import { merkeWeiter, nimmAnsicht } from "./einrichtungStart";
import { HausVorfuehrung } from "../waerme/HausVorfuehrung";
import type { WpBau } from "../waermepumpe/wpBau";
import { sende } from "../rahmen/server";

// Hinweis auf der Gesamtansicht: Demo-Modus oder noch leere Installation.
export function Einstieg({ leer, navigate }: { leer: boolean; navigate: (r: string) => void }) {
  const demo = useDemo();
  if (demo) {
    return (
      <section className="up-banner" aria-label="Demo">
        <p>
          <b>Demo mit einem erfundenen Haus.</b> Alle Werte sind ausgedacht, geschaltet wird nichts Echtes. Änderungen
          gehen beim Beenden verloren.
        </p>
      </section>
    );
  }

  if (!leer) return null;
  return (
    <section className="up-banner" aria-label="Einrichtung">
      <p>
        <b>Willkommen bei FLUX.</b> Es ist noch kein Gerät angelegt. Mit den Ersten Schritten bringst du FLUX in sechs
        kurzen Schritten zum Laufen.
      </p>
      <div className="ui-reihe">
        <button type="button" className="ui-btn haupt" onClick={() => navigate("einrichtung")}>
          Erste Schritte beginnen
        </button>
        <button type="button" className="ui-btn" onClick={() => navigate("importexport")}>
          Einstellungen importieren
        </button>
      </div>
    </section>
  );
}

// --- Gerät finden: Adresse abfragen, gelieferte Zahlen anzeigen, passende auswählen ---
interface Geraet {
  v: string;
  l: string;
  pfad?: string;
  hinweis?: string;
}

interface Wunsch {
  metric: Metric;
  zweck?: Zweck;
  l: string;
  einheit?: string;
  energie?: boolean;
  pflicht?: boolean;
  muster: RegExp[];
  einheiten?: string[];
  an?: boolean;
  tipp?: string;
}

const SHELLY: Geraet = {
  v: "shelly",
  l: "Shelly",
  pfad: "/rpc/Shelly.GetStatus",
  hinweis: "Geräte ab der zweiten Generation (Plus, Pro, Gen3 und neuer)",
};

const TASMOTA: Geraet = { v: "tasmota", l: "Lesekopf oder Steckdose mit Tasmota", pfad: "/cm?cmnd=status%2010" };

const ANDERES: Geraet = {
  v: "json",
  l: "Anderes Gerät mit JSON-Schnittstelle",
  hinweis: "vollständige Adresse, z. B. http://192.168.1.50/status",
};

const ANDERE: Geraet[] = SYSTEME.map((v) => ({ v, l: `Wert aus ${SYSTEMNAME[v]}` }));

const ZAEHLER: Geraet[] = [
  { ...SHELLY, l: "Shelly Pro 3EM oder 3EM-63" },
  { ...TASMOTA, l: "Lesekopf mit Tasmota" },
  ...ANDERE,
  ANDERES,
];

const WECHSELRICHTER: Geraet[] = [
  { v: "opendtu", l: "OpenDTU (Hoymiles)", pfad: "/api/livedata/status" },
  { ...SHELLY, l: "Shelly am Wechselrichter" },
  { ...TASMOTA, l: "Steckdose mit Tasmota" },
  ...ANDERE,
  ANDERES,
];

const NETZWERTE: Wunsch[] = [
  {
    metric: "power",
    l: "Leistung",
    pflicht: true,
    muster: [/^em:\d+\.total_act_power$/, /\.(power_curr|power_cur|power|leistung|watt|curr_w)$/i, /power|leistung/i],
  },
  {
    metric: "gridInTotal",
    l: "Zählerstand Bezug",
    energie: true,
    pflicht: true,
    muster: [/^emdata:\d+\.total_act$/, /(total_in|e_in|bezug|import|1_8_0)/i],
  },
  {
    metric: "gridOutTotal",
    l: "Zählerstand Einspeisung",
    energie: true,
    muster: [/^emdata:\d+\.total_act_ret$/, /(total_out|e_out|einspeis|export|2_8_0)/i],
  },
];

const PVWERTE: Wunsch[] = [
  {
    metric: "power",
    l: "Leistung",
    pflicht: true,
    muster: [/^total\.Power\.v$/, /^(switch|pm1):\d+\.apower$/, /ENERGY\.Power$/, /power|leistung/i],
  },
  {
    metric: "energyTotal",
    l: "Ertrag gesamt",
    energie: true,
    pflicht: true,
    muster: [/^total\.YieldTotal\.v$/, /^(switch|pm1):\d+\.aenergy\.total$/, /ENERGY\.Total$/, /yieldtotal|total/i],
  },
];

const inWh = (pfad: string) => /^(emdata:\d+\.total_act(_ret)?|(switch|pm1):\d+\.aenergy\.total)$/.test(pfad);

interface Wert {
  pfad: string;
  wert: number;
}

// Werte aus Home Assistant. Als App ist FLUX dort schon angemeldet, sonst braucht es einmal Adresse und Token.
type Zusatz = Partial<Quelle>;

function HaFinden({
  system,
  wuensche,
  busy,
  onSpeichern,
  children,
}: {
  system: SystemArt;
  wuensche: Wunsch[];
  busy: boolean;
  onSpeichern: (fields: SourceField[], zusatz: Zusatz) => void;
  children?: ReactNode;
}) {
  const [eingang, setEingang] = useState<{ app: boolean; verbunden: boolean } | null>(null);
  const [wahl, setWahl] = useState<Record<number, { id: string; e?: Entitaet }>>({});
  const [verbindet, setVerbindet] = useState(false);
  const [fehler, setFehler] = useState("");
  useEffect(() => {
    fetch("api/systeme")
      .then((r) => r.json())
      .then((j) =>
        setEingang({
          app: j.app === true && system === "homeassistant",
          verbunden: j.systeme?.find((x: any) => x.art === system)?.lesen.verbunden === true,
        }),
      )
      .catch(() => setFehler("FLUX ist nicht erreichbar."));
  }, []);

  const verbinde = async () => {
    setVerbindet(true);
    setFehler("");
    const ergebnis = (await sende("api/homeassistant/eingang", { an: true })) as any;
    setVerbindet(false);
    haNeuLaden();
    if (ergebnis.ok && ergebnis.verbunden) {
      setEingang({ app: true, verbunden: true });
    } else {
      setFehler(ergebnis.fehler?.text ?? ergebnis.error ?? "Die Verbindung kam nicht zustande.");
    }
  };

  const passt = (x: Wunsch) => (e: Entitaet) => {
    if (x.an) return /^(on|off)$/.test(e.wert);
    if (x.einheiten) return x.einheiten.includes(e.einheit) || (x.einheit === "" && /^(on|off)$/.test(e.wert));
    if (x.energie) return e.einheit === "kWh";
    return e.einheit === (x.einheit ?? "W");
  };

  const speichern = () => {
    const gewaehlte = wuensche.flatMap((x, i) => (wahl[i]?.id.trim() ? [{ x, ...wahl[i] }] : []));
    const haupt = gewaehlte[0]?.e?.einheit;
    onSpeichern(
      gewaehlte.map(({ x: wunsch, id, e: entitaet }) => ({
        metric: wunsch.metric,
        ...(wunsch.zweck ? { zweck: wunsch.zweck } : {}),
        jsonPath: id.trim(),
        label: wunsch.l,
        unit: wunsch.einheiten
          ? entitaet && wunsch.einheiten.includes(entitaet.einheit) && entitaet.einheit !== "m³"
            ? entitaet.einheit
            : (wunsch.einheit ?? "")
          : wunsch.an
            ? ""
            : wunsch.energie
              ? "kWh"
              : (wunsch.einheit ?? "W"),
        ...(wunsch.an || /^(on|off)$/.test(entitaet?.wert ?? "") ? { valueType: "bool" as const } : {}),
      })),
      {
        connection: system,
        ...(haupt === "kWh" && wuensche[0].einheiten && wuensche[0].einheit === "m³" ? { bsEinheit: "kwh" } : {}),
      },
    );
  };

  if (fehler && !eingang) return <Hinweisbox art="fehler">{fehler}</Hinweisbox>;
  if (!eingang) return <div className="ui-leer">Wird geladen …</div>;
  if (!eingang.verbunden) {
    return (
      <>
        {fehler && <Hinweisbox art="fehler">{fehler}</Hinweisbox>}
        {eingang.app ? (
          <button type="button" className="ui-btn haupt ui-abstand" disabled={verbindet} onClick={verbinde}>
            {verbindet ? "Verbindet …" : "Mit Home Assistant verbinden"}
          </button>
        ) : (
          <Hinweisbox>
            FLUX ist noch nicht mit {SYSTEMNAME[system]} verbunden.{" "}
            <SystemLink art={system}>Verbindung einrichten</SystemLink>, danach hier weitermachen.
          </Hinweisbox>
        )}
      </>
    );
  }

  return (
    <div className="er-werte">
      <Formular>
        {wuensche.map((wunsch, i) => (
          <EntitaetFeld
            key={i}
            system={system}
            breit
            label={wunsch.l + (wunsch.pflicht ? "" : " (falls vorhanden)")}
            wert={wahl[i]?.id ?? ""}
            hinweis={wunsch.tipp ?? "Namen eintippen und auswählen"}
            passt={passt(wunsch)}
            onChange={(id, e) => setWahl({ ...wahl, [i]: { id, e } })}
          />
        ))}
      </Formular>
      {children}
      <button
        type="button"
        className="ui-btn haupt ui-abstand"
        disabled={busy || wuensche.some((x, i) => x.pflicht && !wahl[i]?.id.trim())}
        onClick={speichern}
      >
        Übernehmen
      </button>
    </div>
  );
}

function GeraetFinden({
  geraete,
  wuensche,
  haWuensche,
  busy,
  onSpeichern,
  children,
}: {
  geraete: Geraet[];
  wuensche: Wunsch[];
  haWuensche?: Wunsch[];
  busy: boolean;
  onSpeichern: (url: string, fields: SourceField[], zusatz: Zusatz) => void;
  children?: ReactNode;
}) {
  const [geraeteart, setGeraeteart] = useState(geraete[0].v);
  const [adresse, setAdresse] = useState("");
  const [werte, setWerte] = useState<Wert[] | null>(null);
  const [wahl, setWahl] = useState<Record<string, string>>({});
  const [einheit, setEinheit] = useState<Record<string, string>>({});
  const [sucht, setSucht] = useState(false);
  const [fehler, setFehler] = useState("");
  const ger = geraete.find((x) => x.v === geraeteart)!;
  const roh = adresse.trim();
  const url = !roh
    ? ""
    : ger.pfad
      ? `http://${roh.replace(/^https?:\/\//i, "").replace(/\/.*$/, "")}${ger.pfad}`
      : /^https?:\/\//i.test(roh)
        ? roh
        : `http://${roh}`;

  const neu = () => {
    setWerte(null);
    setFehler("");
  };

  const pruefen = async (ereignis: FormEvent) => {
    ereignis.preventDefault();
    if (!url) return;
    setSucht(true);
    neu();
    const ergebnis = await sende("api/sources/werte", { url });
    setSucht(false);
    if (!ergebnis.ok)
      return setFehler([ergebnis.error ?? "Die Abfrage hat nicht geklappt.", ergebnis.tun].filter(Boolean).join(" "));
    const werteliste = ergebnis.werte as Wert[];
    if (!werteliste.length) return setFehler("Das Gerät antwortet, liefert aber keine Zahlen.");
    const werte: Record<string, string> = {};
    const einheiten: Record<string, string> = {};
    for (const x of wuensche) {
      const vergeben = Object.values(werte);
      const t = x.muster.map((m) => werteliste.find((v) => m.test(v.pfad) && !vergeben.includes(v.pfad))).find(Boolean);
      werte[x.metric] = t?.pfad ?? "";
      einheiten[x.metric] = t && inWh(t.pfad) ? "Wh" : "kWh";
    }

    setWerte(werteliste);
    setWahl(werte);
    setEinheit(einheiten);
  };

  const faktor = (x: Wunsch) => (x.energie && einheit[x.metric] === "Wh" ? 0.001 : 1);
  const fehlt = wuensche.some((x) => x.pflicht && !wahl[x.metric]);
  const speichern = () =>
    onSpeichern(
      url,
      wuensche
        .filter((x) => wahl[x.metric])
        .map((x) => ({
          metric: x.metric,
          ...(x.zweck ? { zweck: x.zweck } : {}),
          jsonPath: wahl[x.metric],
          label: x.l,
          unit: x.energie ? "kWh" : (x.einheit ?? "W"),
          ...(faktor(x) !== 1 ? { scale: faktor(x) } : {}),
        })),
      {},
    );

  if (istSystem(ger.v)) {
    return (
      <>
        <Formular>
          <WahlFeld
            breit
            label="Gerät"
            wert={geraeteart}
            optionen={geraete.map((x) => [x.v, x.l])}
            onChange={(v) => {
              setGeraeteart(v);
              neu();
            }}
          />
        </Formular>
        <HaFinden
          key={ger.v}
          system={ger.v}
          wuensche={haWuensche ?? wuensche}
          busy={busy}
          onSpeichern={(f, z) => onSpeichern("", f, z)}
        >
          {children}
        </HaFinden>
      </>
    );
  }

  return (
    <>
      <form onSubmit={pruefen}>
        <Formular>
          <WahlFeld
            breit
            label="Gerät"
            wert={geraeteart}
            optionen={geraete.map((x) => [x.v, x.l])}
            hinweis={ger.hinweis && ger.pfad ? ger.hinweis : undefined}
            onChange={(v) => {
              setGeraeteart(v);
              neu();
            }}
          />
          <TextFeld
            label="Adresse"
            wert={adresse}
            platzhalter={ger.pfad ? "192.168.1.50" : "http://192.168.1.50/status"}
            hinweis={ger.pfad ? "die IP-Adresse steht in der App des Geräts oder im Router" : ger.hinweis}
            onChange={(v) => {
              setAdresse(v);
              neu();
            }}
          />
        </Formular>
        <button type="submit" className={`ui-btn ui-abstand${werte ? "" : " haupt"}`} disabled={!url || sucht}>
          {sucht ? "Wird abgefragt …" : "Verbindung prüfen"}
        </button>
      </form>
      {fehler && <Hinweisbox art="fehler">{fehler}</Hinweisbox>}
      {werte && (
        <div className="er-werte">
          <h4 className="ui-zwischentitel">Das Gerät antwortet. Stimmen diese Werte?</h4>
          <Formular>
            {wuensche.map((wunsch) => {
              const wert = werte.find((w) => w.pfad === wahl[wunsch.metric]);
              return (
                <Feld
                  key={wunsch.metric}
                  breit
                  label={wunsch.l + (wunsch.pflicht ? "" : " (falls vorhanden)")}
                  hinweis={
                    wert ? (
                      <>
                        {wunsch.energie
                          ? `Zählerstand ${zahlText(wert.wert * faktor(wunsch), 1)} kWh`
                          : wunsch.einheit
                            ? `Stand ${zahlText(wert.wert, 1)} ${wunsch.einheit}`
                            : `gerade ${zahlText(wert.wert, 0)} W`}
                      </>
                    ) : (
                      "bitte auswählen"
                    )
                  }
                >
                  <select
                    className="ui-eingabe"
                    value={wahl[wunsch.metric]}
                    onChange={(e) => {
                      const p = e.target.value;
                      setWahl({ ...wahl, [wunsch.metric]: p });
                      if (wunsch.energie) setEinheit({ ...einheit, [wunsch.metric]: inWh(p) ? "Wh" : "kWh" });
                    }}
                  >
                    <option value="">nicht vorhanden</option>
                    {werte.map((w) => (
                      <option key={w.pfad} value={w.pfad}>
                        {w.pfad}: {zahlText(w.wert, 1)}
                      </option>
                    ))}
                  </select>
                  {wunsch.energie && wert && !inWh(wert.pfad) && (
                    <select
                      className="ui-eingabe er-einheit"
                      aria-label={`Einheit von ${wunsch.l}`}
                      value={einheit[wunsch.metric]}
                      onChange={(e) => setEinheit({ ...einheit, [wunsch.metric]: e.target.value })}
                    >
                      <option value="kWh">in kWh</option>
                      <option value="Wh">in Wh</option>
                    </select>
                  )}
                </Feld>
              );
            })}
          </Formular>
          {children}
          <button type="button" className="ui-btn haupt ui-abstand" disabled={fehlt || busy} onClick={speichern}>
            Übernehmen
          </button>
        </div>
      )}
    </>
  );
}

const SCHRITTE = ["Passwort", "Haus", "Stromzähler", "PV-Anlage", "Heizung", "Stromtarif"] as const;
const [HAUS, ZAEHLER_S, PV_S, HEIZUNG, TARIF] = [1, 2, 3, 4, 5];
const ANBINDBAR = ["waermepumpe", "kessel", "fernwaerme"];
const WAERME = ["waermepumpe", "kessel", "fernwaerme", "bhkw", "ofen", "direktheizung", "klima"];

const HIMMEL: Array<[number, string]> = [
  [-90, "Osten"],
  [-45, "Südosten"],
  [0, "Süden"],
  [45, "Südwesten"],
  [90, "Westen"],
  [135, "Nordwesten"],
  [180, "Norden"],
  [-135, "Nordosten"],
];

export function EinrichtungPage({ navigate }: { navigate: (r: string) => void }) {
  const [start] = useState(nimmAnsicht);
  const [schritt, setSchritt] = useState(() => (start ? HEIZUNG : 0));
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const [busy, setBusy] = useState(false);
  const [quellen, setQuellen] = useState<Quelle[] | null>(null);
  const [schutz, setSchutz] = useState(false);
  const [fehler, setFehler] = useState(false);
  const anlage = useAnlage();
  const teile = (anlage.a?.teile ?? []).filter((t) => t.art !== "raum");
  // Was es im Haus nicht gibt, wird übersprungen. Ohne Angaben erscheint alles.
  const entfaellt = (n: number) =>
    teile.length > 0 &&
    ((n === PV_S && !teile.some((t) => t.art === "pv")) ||
      (n === HEIZUNG && !teile.some((t) => WAERME.includes(t.art))));
  const naechster = (n: number, d: 1 | -1) => {
    let x = n + d;
    while (entfaellt(x)) x += d;
    return x;
  };

  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const lade = useCallback(async () => {
    try {
      const [quellenDaten, anmeldung] = await Promise.all(
        ["api/sources", "api/auth/status"].map((u) =>
          fetch(u).then((r) => {
            if (!r.ok) throw 0;
            return r.json();
          }),
        ),
      );

      if (!Array.isArray(quellenDaten)) throw 0;
      setQuellen(quellenDaten);
      setSchutz(anmeldung.aktiv === true && !anmeldung.start);
      setFehler(false);
    } catch {
      setFehler(true);
    }
  }, []);

  useEffect(() => {
    void lade();
  }, [lade]);
  const geh = (n: number) => {
    setSchritt(n);
    window.scrollTo(0, 0);
  };

  // Immer an den aktuellen Stand anhängen, nie eine alte Liste zurückschreiben.
  const ergaenze = async (quelle: Quelle): Promise<boolean> => {
    setBusy(true);
    let ergebnis: any;
    try {
      const a = await fetch("api/sources");
      const l = await a.json();
      if (!a.ok || !Array.isArray(l)) throw 0;
      ergebnis = await sende("api/sources", { sources: [...l, quelle] });
    } catch {
      ergebnis = { ok: false, error: "FLUX ist nicht erreichbar." };
    }

    setBusy(false);
    setMeldung(
      ergebnis.ok
        ? { ok: true, text: `„${quelle.label}“ ist angelegt.` }
        : { ok: false, text: `Nicht gespeichert: ${ergebnis.error}` },
    );
    await lade();
    return !!ergebnis.ok;
  };

  const quelle = (p: Partial<Quelle> & { role: string; label: string }): Quelle => ({
    id: "quelle_" + Math.random().toString(36).slice(2, 8),
    url: "",
    enabled: true,
    intervalSec: 5,
    timeoutMs: 3000,
    fields: [],
    ...p,
  });

  const vorhanden = (rollen: string[]) => (quellen ?? []).filter((q) => rollen.includes(q.role) && q.enabled);
  const weiter = (
    <div className="ui-reihe er-nav">
      {schritt > 0 && (
        <button type="button" className="ui-btn" onClick={() => geh(naechster(schritt, -1))}>
          Zurück
        </button>
      )}
      <button type="button" className="ui-btn" onClick={() => geh(naechster(schritt, 1))}>
        {schritt === SCHRITTE.length - 1 ? "Zum Abschluss" : "Weiter"}
      </button>
    </div>
  );

  return (
    <Seite
      titel="Erste Schritte"
      info={
        <>
          <p>
            Hier bringst du FLUX zum Laufen. Vom Haus fragt FLUX hier nur das Nötigste. Räume, Heizung und Stromanlage
            im Einzelnen kommen danach unter „Gebäude & Anlagen“.
          </p>
          <p>Jeder Schritt lässt sich überspringen und später nachholen. Was du übernimmst, ist sofort gespeichert.</p>
          <p>Speicher, Wallbox und weitere Geräte legst du danach unter Einstellungen, Quellen an.</p>
        </>
      }
    >
      <div className="er">
        <ol className="er-schritte" aria-label="Schritte">
          {SCHRITTE.map((schrittname, i) => (
            <li key={schrittname} className={i === schritt ? "jetzt" : i < schritt ? "war" : ""}>
              <button
                type="button"
                aria-current={i === schritt ? "step" : undefined}
                disabled={i !== schritt && entfaellt(i)}
                onClick={() => geh(i)}
              >
                <b>{i + 1}</b>
                <span>{schrittname}</span>
              </button>
            </li>
          ))}
        </ol>
        {fehler && (
          <Hinweisbox art="fehler">
            Der Stand konnte nicht geladen werden.{" "}
            <button type="button" className="ui-btn" onClick={lade}>
              Erneut versuchen
            </button>
          </Hinweisbox>
        )}
        {!quellen ? (
          !fehler && (
            <Karte>
              <div className="ui-leer">Wird geladen …</div>
            </Karte>
          )
        ) : (
          <>
            {schritt === 0 && <Passwort gesetzt={schutz} melde={setMeldung} fertig={lade} />}
            {schritt === HAUS &&
              (anlage.fehler ? (
                <Hinweisbox art="fehler">
                  Die Angaben konnten nicht geladen werden.{" "}
                  <button type="button" className="ui-btn" onClick={anlage.lade}>
                    Erneut versuchen
                  </button>
                </Hinweisbox>
              ) : !anlage.a ? (
                <Karte>
                  <div className="ui-leer">Wird geladen …</div>
                </Karte>
              ) : (
                <>
                  <p className="ui-neben">
                    Adresssuche und Karte kommen von OpenStreetMap, die Prognosen später von forecast.solar und Bright
                    Sky.
                  </p>
                  <HausKurz stand={anlage} anlage={anlage.a} melde={setMeldung} />
                </>
              ))}
            {schritt === ZAEHLER_S && <EnergieDashboard melde={setMeldung} fertig={lade} imAssistent />}
            {schritt === ZAEHLER_S && (
              <Zaehler quellen={vorhanden(["grid", "gridEmu"])} busy={busy} anlegen={(p) => ergaenze(quelle(p))} />
            )}
            {schritt === PV_S && (
              <PvEinrichten
                quellen={vorhanden(["pv"])}
                busy={busy}
                melde={setMeldung}
                anlegen={async (p) => {
                  const s = quelle(p);
                  return (await ergaenze(s)) ? s.id : null;
                }}
              />
            )}
            {schritt === HEIZUNG && (!teile.length || teile.some((t) => ANBINDBAR.includes(t.art))) && (
              <Heizung
                quellen={quellen.filter((q) => q.enabled && (q.role === "brennstoff" || q.deviceType === "heatpump"))}
                busy={busy}
                melde={setMeldung}
                anlegen={async (p) => {
                  const s = quelle(p);
                  return (await ergaenze(s)) ? s.id : null;
                }}
              />
            )}
            {schritt === HEIZUNG && <Ansicht auf={start} stand={quellen.length} />}
            {schritt === TARIF && <Tarif melde={setMeldung} />}
            {schritt >= SCHRITTE.length && (
              <Karte titel="Fertig">
                {vorhanden(["grid", "gridEmu"]).length ? (
                  <p>
                    FLUX zeichnet ab jetzt auf. Die ersten Viertelstundenwerte erscheinen nach etwa einer halben Stunde.
                  </p>
                ) : (
                  <Hinweisbox>
                    Es fehlt noch ein Stromzähler. Ohne ihn kann FLUX keine Bilanz bilden.{" "}
                    <button type="button" className="ui-btn" onClick={() => geh(ZAEHLER_S)}>
                      Stromzähler anlegen
                    </button>
                  </Hinweisbox>
                )}
                <p>
                  Im Menü steht nur, was zu deinem Haus passt. Neue Seiten erscheinen, sobald du das passende Gerät
                  anlegst. Alle zeigt der <a href="#/visualisierung">Menü-Editor</a>.
                </p>
                <p>
                  Später kannst du <a href="#/quellen">weitere Geräte anlegen</a>,{" "}
                  <a href="#/automatisierung">Regeln erstellen</a> oder{" "}
                  <a href="#/benachrichtigungen">Nachrichten aufs Handy</a> einrichten.
                </p>
                <h4 className="ui-zwischentitel">Wie möchtest du weitermachen?</h4>
                <p>
                  Beschreibst du dein Haus genauer, zeichnet FLUX, wie alles zusammenhängt, und berechnet, wie viel
                  Wärme jeder Raum braucht. Das geht auch später, unter <a href="#/anlage">Gebäude & Anlagen</a>.
                </p>
                <div className="ui-reihe ui-abstand">
                  <button type="button" className="ui-btn haupt" onClick={() => navigate("")}>
                    Fertig, zur Gesamtansicht
                  </button>
                  <button
                    type="button"
                    className="ui-btn"
                    onClick={() => {
                      merkeWeiter();
                      navigate("anlage");
                    }}
                  >
                    Haus genauer beschreiben
                  </button>
                  <button type="button" className="ui-btn" onClick={() => geh(SCHRITTE.length - 1)}>
                    Zurück
                  </button>
                </div>
              </Karte>
            )}
            {schritt < SCHRITTE.length && weiter}
          </>
        )}
      </div>
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}

// Vorschau der Liveansicht. Ausgangspunkt ist, was schon unter „Gebäude & Anlagen“ steht, sonst die angelegte Heizung.
function Ansicht({ auf, stand }: { auf: boolean; stand: number }) {
  const [zeig, setZeig] = useState(auf);
  return zeig ? (
    <AnsichtBild key={stand} />
  ) : (
    <Karte titel="Vorschau">
      <div className="ui-wahlzeile">
        <div>So sieht deine Heizung später in der Liveansicht aus.</div>
        <button type="button" className="ui-btn" onClick={() => setZeig(true)}>
          Vorschau ansehen
        </button>
      </div>
    </Karte>
  );
}

function AnsichtBild() {
  const [bau, setBau] = useState<WpBau | null | undefined>(undefined);
  useEffect(() => {
    fetch("api/anlage/ansicht")
      .then((r) => r.json())
      .then((j) => setBau(j.bau ?? null))
      .catch(() => setBau(null));
  }, []);

  return bau === undefined ? (
    <Karte>
      <div className="ui-leer">Wird geladen …</div>
    </Karte>
  ) : (
    <HausVorfuehrung start={bau} />
  );
}

function Passwort({
  gesetzt,
  melde,
  fertig,
}: {
  gesetzt: boolean;
  melde: (m: Rueckmeldung) => void;
  fertig: () => void;
}) {
  const [neu, setNeu] = useState("");
  const [nochmal, setNochmal] = useState("");
  const [busy, setBusy] = useState(false);
  if (gesetzt) {
    return (
      <Karte titel="Passwort">
        <p>
          Ein Passwort ist festgelegt. Ändern kannst du es in <a href="#/profil">deinem Profil</a>. Weitere Personen
          legst du unter <a href="#/zugriff">Nutzer & Zugriff</a> an.
        </p>
      </Karte>
    );
  }

  const speichern = async (ereignis: FormEvent) => {
    ereignis.preventDefault();
    setBusy(true);
    const ergebnis = await sende("api/auth/passwort", { neu });
    setBusy(false);
    melde(
      ergebnis.ok
        ? { ok: true, text: "Das Passwort ist festgelegt." }
        : { ok: false, text: ergebnis.error ?? "Das hat nicht geklappt." },
    );

    if (ergebnis.ok) fertig();
  };

  const feld = (label: string, wert: string, setze: (v: string) => void) => (
    <Feld label={label}>
      <input
        className="ui-eingabe"
        type="password"
        autoComplete="new-password"
        value={wert}
        onChange={(e) => setze(e.target.value)}
      />
    </Feld>
  );

  return (
    <Karte titel="Passwort festlegen">
      <p>
        Ohne Passwort kann jedes Gerät im Heimnetz FLUX bedienen. Mit Passwort spielst du außerdem neue Versionen direkt
        hier ein.
      </p>
      <form onSubmit={speichern}>
        <input type="text" name="username" autoComplete="username" value="FLUX" readOnly hidden />
        <Formular>
          {feld("Passwort", neu, setNeu)}
          {feld("Passwort wiederholen", nochmal, setNochmal)}
        </Formular>
        {(neu.length > 0 && neu.length < 8) || (nochmal && neu !== nochmal) ? (
          <p className="ui-neben ui-abstand">
            {neu.length < 8
              ? "Das Passwort braucht mindestens 8 Zeichen."
              : "Die beiden Eingaben stimmen nicht überein."}
          </p>
        ) : null}
        <button type="submit" className="ui-btn haupt ui-abstand" disabled={busy || neu.length < 8 || neu !== nochmal}>
          Festlegen
        </button>
      </form>
    </Karte>
  );
}

const Vorhanden = ({ da, was }: { da: Quelle[]; was: string }) => (
  <Karte titel={was}>
    <p>
      Angelegt: <b>{da.map((q) => q.label).join(", ")}</b>. Ändern kannst du das unter <a href="#/quellen">Quellen</a>.
    </p>
  </Karte>
);

type Anlegen = (p: Partial<Quelle> & { role: string; label: string }) => Promise<unknown>;

function Zaehler({ quellen, busy, anlegen }: { quellen: Quelle[]; busy: boolean; anlegen: Anlegen }) {
  const [jahr, setJahr] = useState<number | "">(3500);
  if (quellen.length) return <Vorhanden da={quellen} was="Stromzähler" />;
  return (
    <>
      <Karte
        titel="Stromzähler"
        info={
          <p>
            Gemeint ist der Zähler am Netzanschluss. Er muss Bezug und Einspeisung messen. Geräte über MQTT oder das
            Smart Meter Gateway legst du unter Quellen an.
          </p>
        }
      >
        <GeraetFinden
          geraete={ZAEHLER}
          wuensche={NETZWERTE}
          busy={busy}
          onSpeichern={(url, fields, z) => void anlegen({ role: "grid", label: "Stromzähler", url, fields, ...z })}
        >
          <p className="ui-neben">Bei Einspeisung muss die Leistung negativ sein.</p>
        </GeraetFinden>
      </Karte>
      <Karte titel="Noch kein Messgerät?">
        <p>
          Dann rechnet FLUX mit einem typischen Haushalt. So kannst du alles ausprobieren und den Zähler später
          austauschen.
        </p>
        <Formular>
          <ZahlFeld label="Verbrauch im Jahr" einheit="kWh" min={100} max={100000} wert={jahr} onChange={setJahr} />
        </Formular>
        <button
          type="button"
          className="ui-btn ui-abstand"
          disabled={busy || !jahr}
          onClick={() =>
            void anlegen({
              role: "gridEmu",
              label: "Netzanschluss, simuliert",
              emuProfile: "H25",
              jahresverbrauch: Number(jahr),
              intervalSec: 30,
            })
          }
        >
          Haushalt simulieren
        </button>
      </Karte>
    </>
  );
}

function PvEinrichten({
  quellen,
  busy,
  melde,
  anlegen,
}: {
  quellen: Quelle[];
  busy: boolean;
  melde: (m: Rueckmeldung) => void;
  anlegen: (p: Partial<Quelle> & { role: string; label: string }) => Promise<string | null>;
}) {
  const [kwp, setKwp] = useState<number | "">("");
  const [azimut, setAzimut] = useState(0);
  const [neigung, setNeigung] = useState<number | "">(35);
  if (quellen.length) {
    return (
      <>
        <Vorhanden da={quellen} was="PV-Anlage" />
        <p className="ui-neben">
          Größe und Ausrichtung für die Prognose stehen unter <a href="#/anlage">Gebäude & Anlagen</a>.
        </p>
      </>
    );
  }

  const speichern = async (url: string, fields: SourceField[], zusatz: Zusatz) => {
    const id = await anlegen({ role: "pv", label: "PV-Anlage", url, fields, pvTarget: "ac", ...zusatz });
    if (!id || !kwp) return;
    const alle = await fetch("api/pvanlagen")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);

    const ergebnis = Array.isArray(alle)
      ? await sende("api/pvanlagen", {
          anlagen: [
            ...alle,
            {
              id: `anlage_${id}`,
              name: "PV-Anlage",
              sourceIds: [id],
              strings: [
                {
                  id: `string_${id}`,
                  nr: 1,
                  moduleCount: 1,
                  moduleWp: Math.round(kwp * 1000),
                  azimuth: azimut,
                  tilt: neigung === "" ? 35 : neigung,
                },
              ],
            },
          ],
        })
      : { ok: false };

    if (!ergebnis.ok) {
      melde({
        ok: false,
        text: "Die Anlage ist angelegt, die Angaben für die Prognose aber nicht. Trage sie unter Gebäude & Anlagen nach.",
      });
    }
  };

  return (
    <Karte
      titel="PV-Anlage"
      info={<p>Mehrere Dachflächen oder Wechselrichter ergänzt du später unter Quellen und Gebäude & Anlagen.</p>}
    >
      <p className="ui-neben">Ohne PV-Anlage gehst du einfach weiter.</p>
      <GeraetFinden
        geraete={WECHSELRICHTER}
        wuensche={PVWERTE}
        busy={busy}
        onSpeichern={(url, fields, z) => void speichern(url, fields, z)}
      >
        <h4 className="ui-zwischentitel">Für die Ertragsprognose</h4>
        <Formular>
          <ZahlFeld
            label="Leistung der Module"
            einheit="kWp"
            min={0}
            max={1000}
            wert={kwp}
            onChange={setKwp}
            hinweis="ohne Angabe gibt es keine Prognose"
          />
          <WahlFeld label="Ausrichtung" wert={azimut} optionen={HIMMEL} onChange={setAzimut} />
          <ZahlFeld
            label="Neigung"
            einheit="°"
            min={0}
            max={90}
            wert={neigung}
            onChange={setNeigung}
            hinweis="0 ist flach, 90 ist senkrecht"
          />
        </Formular>
      </GeraetFinden>
    </Karte>
  );
}

// --- Heizung: erst die Art, dann nur die Angaben, die dafür nötig sind ---
type HzArt = "wp" | "gas" | "fernwaerme" | "oel" | "fluessiggas" | "pellets" | "scheitholz" | "hackschnitzel";

const HEIZUNGEN: Array<[HzArt, string]> = [
  ["wp", "Wärmepumpe"],
  ["gas", "Gas"],
  ["fernwaerme", "Fernwärme"],
  ["oel", "Öl"],
  ["pellets", "Pellets"],
  ["scheitholz", "Scheitholz"],
  ["hackschnitzel", "Hackschnitzel"],
  ["fluessiggas", "Flüssiggas"],
];

const KAMERA: Geraet = { v: "aiedge", l: "Zählerkamera (AI-on-the-Edge)", pfad: "/json" };
type HzAnlegen = (p: Partial<Quelle> & { role: string; label: string }) => Promise<string | null>;

function Heizung({
  quellen,
  busy,
  melde,
  anlegen,
}: {
  quellen: Quelle[];
  busy: boolean;
  melde: (m: Rueckmeldung) => void;
  anlegen: HzAnlegen;
}) {
  useDesign();
  const [art, setArt] = useState<HzArt | "">("");
  const [weitere, setWeitere] = useState(false);
  const fertig = () => {
    setArt("");
    setWeitere(false);
  };

  if (quellen.length && !weitere) {
    return (
      <>
        <Vorhanden da={quellen} was="Heizung" />
        <button type="button" className="ui-btn" onClick={() => setWeitere(true)}>
          Weitere Heizung hinzufügen
        </button>
      </>
    );
  }

  return (
    <>
      <Karte
        titel="Womit heizt du?"
        info={
          <p>
            FLUX vergleicht damit, was deine Wärme kostet und wie viel CO₂ sie verursacht. Heizt du mit mehreren
            Geräten, legst du sie nacheinander an.
          </p>
        }
      >
        <p className="ui-neben">
          Du kannst diesen Schritt auch überspringen. Heizstab und Solarthermie legst du später unter Quellen an.
        </p>
        <div className="er-arten" role="group" aria-label="Art der Heizung">
          {HEIZUNGEN.map(([v, l]) => (
            <button key={v} type="button" aria-pressed={art === v} onClick={() => setArt(v)}>
              <Symbol name={v === "wp" ? "waerme" : v === "fernwaerme" ? "haus" : "flamme"} groesse={24} />
              <i style={{ background: dfarbe(WAERME_FARBEN[v]) }} />
              {l}
            </button>
          ))}
        </div>
      </Karte>
      {art === "wp" && <WpHeizung busy={busy} anlegen={anlegen} fertig={fertig} />}
      {art && art !== "wp" && (
        <BrennstoffHeizung
          key={art}
          art={art}
          name={HEIZUNGEN.find(([v]) => v === art)![1]}
          busy={busy}
          melde={melde}
          anlegen={anlegen}
          fertig={fertig}
        />
      )}
    </>
  );
}

const WP_ZAEHLER: Geraet[] = [
  { ...SHELLY, l: "Shelly" },
  { ...TASMOTA, l: "Steckdose oder Zähler mit Tasmota" },
  ...ANDERE,
  ANDERES,
];

const WPWERTE: Wunsch[] = [
  {
    metric: "power",
    l: "Leistung",
    pflicht: true,
    muster: [/^em:\d+\.total_act_power$/, /^(switch|pm1):\d+\.apower$/, /ENERGY\.Power$/, /power|leistung/i],
  },
  {
    metric: "energyTotal",
    l: "Energie gesamt",
    energie: true,
    pflicht: true,
    muster: [/^emdata:\d+\.total_act$/, /^(switch|pm1):\d+\.aenergy\.total$/, /ENERGY\.Total$/, /total|energy/i],
  },
];

function WpHeizung({ busy, anlegen, fertig }: { busy: boolean; anlegen: HzAnlegen; fertig: () => void }) {
  const [weg, setWeg] = useState<"heishamon" | "strom">("heishamon");
  const [adresse, setAdresse] = useState("");
  const [test, setTest] = useState<{
    ok: boolean;
    error?: string;
    display?: Array<{ label: string; value: unknown; unit?: string }>;
  } | null>(null);

  const [sucht, setSucht] = useState(false);
  const url = adresse.trim()
    ? `http://${adresse
        .trim()
        .replace(/^https?:\/\//i, "")
        .replace(/\/.*$/, "")}/json`
    : "";

  const basis = { role: "consumer", label: "Wärmepumpe", deviceType: "heatpump" };
  const pruefen = async (ereignis: FormEvent) => {
    ereignis.preventDefault();
    if (!url) return;
    setSucht(true);
    setTest(null);
    setTest(
      (await sende("api/sources/test", {
        source: {
          ...basis,
          id: "test",
          url,
          wpAnbindung: "heishamon",
          enabled: true,
          intervalSec: 5,
          timeoutMs: 6000,
          fields: [],
        },
      })) as any,
    );

    setSucht(false);
  };

  const grad = (test?.display ?? []).filter((x) => x.unit === "°C" && typeof x.value === "number").slice(0, 3);
  const leer = !!test?.ok && !grad.length;
  return (
    <Karte
      titel="Wärmepumpe"
      info={
        <p>
          HeishaMon ist ein kleiner Adapter für Wärmepumpen von Panasonic. Mit ihm kennt FLUX auch Temperaturen und
          abgegebene Wärme. Ein Stromzähler liefert nur den Verbrauch. Den gibt es auch aus Home Assistant. Weitere
          Werte und MQTT legst du unter Quellen an.
        </p>
      }
    >
      <Umschalter
        label="Anbindung"
        optionen={[
          { v: "heishamon", l: "Panasonic mit HeishaMon" },
          { v: "strom", l: "Nur Stromzähler" },
        ]}
        wert={weg}
        onChange={(v) => {
          setWeg(v);
          setTest(null);
        }}
      />
      {weg === "strom" ? (
        <GeraetFinden
          geraete={WP_ZAEHLER}
          wuensche={WPWERTE}
          busy={busy}
          onSpeichern={async (u, fields, z) => {
            if (await anlegen({ ...basis, url: u, fields, wpAnbindung: "rest", ...z })) fertig();
          }}
        />
      ) : (
        <>
          <form onSubmit={pruefen}>
            <Formular>
              <TextFeld
                label="Adresse von HeishaMon"
                wert={adresse}
                platzhalter="192.168.1.164"
                onChange={(v) => {
                  setAdresse(v);
                  setTest(null);
                }}
              />
            </Formular>
            <button type="submit" className={`ui-btn ui-abstand${test?.ok ? "" : " haupt"}`} disabled={!url || sucht}>
              {sucht ? "Wird abgefragt …" : "Verbindung prüfen"}
            </button>
          </form>
          {test && (!test.ok || leer) && (
            <Hinweisbox art="fehler">
              {leer
                ? "Unter dieser Adresse antwortet etwas, aber keine Wärmepumpe mit HeishaMon."
                : (test.error ?? "Die Abfrage hat nicht geklappt.")}
            </Hinweisbox>
          )}
          {test?.ok && !leer && (
            <div className="er-werte">
              <h4 className="ui-zwischentitel">Die Wärmepumpe antwortet. Stimmen diese Werte?</h4>
              <Werteliste zeilen={grad.map((x) => [x.label, `${zahlText(x.value as number, 1)} °C`])} />
              <button
                type="button"
                className="ui-btn haupt ui-abstand"
                disabled={busy}
                onClick={async () => {
                  if (await anlegen({ ...basis, url, wpAnbindung: "heishamon" })) fertig();
                }}
              >
                Übernehmen
              </button>
            </div>
          )}
        </>
      )}
    </Karte>
  );
}

// Brennstoffe, deren Heizung nicht einfach „<Brennstoff>heizung“ heißt.
const HEIZUNGSNAME: Record<string, string> = {
  fernwaerme: "Fernwärme",
  pellets: "Pelletheizung",
  scheitholz: "Holzheizung",
  hackschnitzel: "Hackschnitzelheizung",
};

function BrennstoffHeizung({
  art,
  name,
  busy,
  melde,
  anlegen,
  fertig,
}: {
  art: Exclude<HzArt, "wp">;
  name: string;
  busy: boolean;
  melde: (m: Rueckmeldung) => void;
  anlegen: HzAnlegen;
  fertig: () => void;
}) {
  const brennstoffart = bsArt({ bsArt: art });
  const [brSystem, setBrSystem] = useState<SystemArt>("homeassistant");
  const [weg, setWeg] = useState<"zaehler" | "hand" | "leistung">(brennstoffart.vertrag ? "zaehler" : "hand");
  const [nenn, setNenn] = useState<number | "">("");
  const [stand, setStand] = useState<number | "">("");
  const [preis, setPreis] = useState<number | "">("");
  const [grund, setGrund] = useState<number | "">("");
  const wuensche: Wunsch[] = [
    {
      metric: "info",
      zweck: "haupt",
      l: "Zählerstand",
      pflicht: true,
      ...(brennstoffart.e === "kWh" ? { energie: true } : { einheit: brennstoffart.e }),
      muster: [/^main\.value$/, /total|value|stand|zaehler|gas|counter/i],
    },
  ];

  // Was eine Heizung in Home Assistant sonst noch meldet, erscheint in der Liveansicht.
  const mehr: Wunsch[] =
    art === "fernwaerme"
      ? []
      : (
          [
            ["vorlauf", "Vorlauf"],
            ["ruecklauf", "Rücklauf"],
            ["wwTemperatur", "Warmwasser"],
          ] as Array<[Zweck, string]>
        ).map(([zweck, l]) => ({ metric: "info" as const, zweck, l, einheit: "°C", muster: [] }));

  const heizt: Wunsch[] =
    art === "fernwaerme"
      ? []
      : [
          {
            metric: "info",
            zweck: "wwBetrieb",
            l: "Bereitet Warmwasser",
            an: true,
            muster: [],
            tipp: "Zustand an oder aus, trennt Heizung und Warmwasser",
          },
        ];

  const haZaehler: Wunsch[] = [
    {
      metric: "info",
      zweck: "haupt",
      l: "Zählerstand",
      pflicht: true,
      einheit: brennstoffart.e,
      einheiten: art === "gas" ? ["m³", "kWh"] : brennstoffart.e === "l" ? ["m³"] : [brennstoffart.e],
      muster: [],
      tipp: "am besten ein Zähler, der nicht jeden Tag neu beginnt",
    },
    ...mehr,
    ...heizt,
  ];

  const haBrenner: Wunsch[] = [
    {
      metric: "info",
      zweck: "haupt",
      l: "Brenner",
      pflicht: true,
      einheit: "",
      einheiten: ["%", "W"],
      muster: [],
      tipp: "Modulation in %, Leistung oder ein Zustand an und aus",
    },
    ...mehr,
    ...heizt,
  ];

  const speichern = async (url: string, fields: SourceField[], zusatz: Zusatz = {}) => {
    const id = await anlegen({
      role: "brennstoff",
      label: HEIZUNGSNAME[art] ?? `${name}heizung`,
      url,
      fields,
      bsArt: art,
      bsMessung: weg,
      intervalSec: 30,
      ...(weg === "leistung" && nenn !== "" ? { bsLeistungKw: nenn } : {}),
      ...zusatz,
    });

    if (!id) return;
    let ok = true;
    if (weg === "hand" && brennstoffart.vertrag && stand !== "") {
      ok = (await sende("api/brennstoff/ablesung", { source: id, tag: isoLokal(), stand })).ok;
    }

    if (brennstoffart.vertrag && (preis !== "" || grund !== "")) {
      try {
        const perioden = await fetch(`api/perioden/${art}`).then((r) => {
          if (!r.ok) throw 0;
          return r.json();
        });
        const zeitraum = giltAm(perioden, isoLokal())!;
        ok =
          (
            await sende(`api/perioden/${art}`, {
              perioden: perioden.map((periode: any) =>
                periode.gueltigAb === zeitraum.gueltigAb
                  ? {
                      ...periode,
                      werte: {
                        ...periode.werte,
                        ...(preis !== "" ? { arbeitspreisCt: preis } : {}),
                        ...(grund !== "" ? { grundpreisMonat: grund } : {}),
                      },
                    }
                  : periode,
              ),
            })
          ).ok && ok;
      } catch {
        ok = false;
      }
    }

    if (!ok) {
      melde({
        ok: false,
        text: "Die Heizung ist angelegt, Preis oder Zählerstand aber nicht. Trage sie unter Wärme, Brennstofftarif nach.",
      });
    }

    fertig();
  };

  const preise = brennstoffart.vertrag ? (
    <>
      <h4 className="ui-zwischentitel">Was kostet {name}?</h4>
      <Formular>
        <ZahlFeld
          label="Arbeitspreis"
          einheit="ct/kWh"
          min={0}
          wert={preis}
          onChange={setPreis}
          hinweis="mit allen Steuern"
        />
        <ZahlFeld label="Grundpreis" einheit="€ im Monat" min={0} wert={grund} onChange={setGrund} />
      </Formular>
    </>
  ) : (
    <p className="ui-neben ui-abstand">
      Lieferungen mit Menge und Rechnungsbetrag{weg === "hand" ? " und den abgelesenen Vorrat" : ""} trägst du danach
      unter Wärme, Brennstofftarif ein.
    </p>
  );

  return (
    <Karte
      titel={name}
      info={
        <p>
          {brennstoffart.vertrag
            ? "Brennwert, Zustandszahl, Boni und weitere Zeiträume stehen später unter Wärme, Brennstofftarif."
            : "Füllstandsensoren im Tank oder Lager legst du unter Quellen an."}
        </p>
      }
    >
      <Umschalter
        label="Verbrauch"
        optionen={[
          { v: "zaehler" as const, l: "Zähler" },
          ...(art === "fernwaerme" ? [] : [{ v: "leistung" as const, l: "Nur Brenner" }]),
          { v: "hand" as const, l: "Von Hand ablesen" },
        ]}
        wert={weg}
        onChange={setWeg}
      />
      {weg === "zaehler" ? (
        <GeraetFinden
          geraete={[KAMERA, { ...TASMOTA, l: "Lesekopf mit Tasmota" }, ...ANDERE, ANDERES]}
          wuensche={wuensche}
          haWuensche={haZaehler}
          busy={busy}
          onSpeichern={(u, f, z) => void speichern(u, f, z)}
        >
          {preise}
        </GeraetFinden>
      ) : weg === "leistung" ? (
        <>
          <Formular>
            <WahlFeld
              label="Heizung ist bekannt in"
              wert={brSystem}
              optionen={SYSTEME.map((x) => [x, SYSTEMNAME[x]] as [string, string])}
              onChange={(v) => setBrSystem(v as SystemArt)}
            />
          </Formular>
          <p className="ui-neben">
            Kennt das System die Heizung, aber keinen Zähler, schätzt FLUX den Verbrauch daraus, wie stark der Brenner
            läuft.
          </p>
          <HaFinden
            key={brSystem}
            system={brSystem}
            wuensche={haBrenner}
            busy={busy || nenn === ""}
            onSpeichern={(f, z) => void speichern("", f, z)}
          >
            <Formular>
              <ZahlFeld
                label="Größte Leistung des Brenners"
                einheit="kW"
                min={0.1}
                wert={nenn}
                onChange={setNenn}
                hinweis="steht auf dem Typenschild als Wärmebelastung"
              />
            </Formular>
            {preise}
          </HaFinden>
        </>
      ) : (
        <>
          {brennstoffart.vertrag && (
            <Formular>
              <ZahlFeld
                label="Zählerstand heute"
                einheit={brennstoffart.e}
                min={0}
                wert={stand}
                onChange={setStand}
                hinweis="kannst du auch später eintragen"
              />
            </Formular>
          )}
          {preise}
          <button
            type="button"
            className="ui-btn haupt ui-abstand"
            disabled={busy}
            onClick={() => void speichern("", [])}
          >
            Übernehmen
          </button>
        </>
      )}
    </Karte>
  );
}

interface TarifWerte {
  mode: "fix" | "dyn";
  preis: number | "";
  aufschlag: number | "";
  netz: number | "";
  grund: number | "";
  verguetung: number | "";
  eeg: "vor2502" | "ab2502";
  p14a: "nein" | "m1" | "m13";
}

function Tarif({ melde }: { melde: (m: Rueckmeldung) => void }) {
  const [tarifWerte, setTarifWerte] = useState<TarifWerte | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState(false);
  const hole = () =>
    Promise.all(
      ["stromtarif", "modul1", "modul3"].map((b) =>
        fetch(`api/perioden/${b}`).then((r) => {
          if (!r.ok) throw 0;
          return r.json();
        }),
      ),
    ).then((l) =>
      l.map((x) => {
        if (!Array.isArray(x) || !x.length) throw 0;
        return x as Array<{ gueltigAb: string; werte: any }>;
      }),
    );

  const rund = (x: number) => Math.round(x * 1e6) / 1e6;
  useEffect(() => {
    Promise.all([hole(), fetch("api/state").then((r) => r.json())])
      .then(([[stromtarif, modul1, modul3], zustand]) => {
        const heute = isoLokal();
        const tarifwerte = giltAm(stromtarif as any, heute)!.werte;
        const modul1Werte = giltAm(modul1 as any, heute)!.werte;
        const modul3Werte = giltAm(modul3 as any, heute)!.werte;
        setTarifWerte({
          mode: tarifwerte.tarifMode as "fix" | "dyn",
          preis: rund((tarifwerte.strompreis as number) * 100),
          aufschlag: tarifwerte.beschaffung as number,
          netz: modul3Werte.netzentgeltStandard as number,
          grund: tarifwerte.grundgebuehrMonat as number,
          verguetung: rund(zustand.settings.einspeiseverguetung * 100),
          eeg: zustand.settings.eegRegelung,
          p14a: modul1Werte.paragraf14aModul1Aktiv ? (modul3Werte.paragraf14aAktiv ? "m13" : "m1") : "nein",
        });
      })
      .catch(() => setFehler(true));
  }, []);

  if (fehler) return <Hinweisbox art="fehler">Die Tarifdaten konnten nicht geladen werden.</Hinweisbox>;
  if (!tarifWerte) {
    return (
      <Karte>
        <div className="ui-leer">Wird geladen …</div>
      </Karte>
    );
  }

  const set = (p: Partial<TarifWerte>) => setTarifWerte({ ...tarifWerte, ...p });
  const zahlOderNull = (x: number | "") => (x === "" ? 0 : x);
  const speichern = async () => {
    setBusy(true);
    let ok = true;
    try {
      const [stromtarif, modul1, modul3] = await hole();
      const heute = isoLokal();
      const aendere = (l: Array<{ gueltigAb: string; werte: any }>, p: object) => {
        const a = giltAm(l as any, heute)!;
        return l.map((z) => (z.gueltigAb === a.gueltigAb ? { ...z, werte: { ...z.werte, ...p } } : z));
      };

      for (const [blockname, perioden] of [
        [
          "stromtarif",
          aendere(stromtarif, {
            tarifMode: tarifWerte.mode,
            grundgebuehrMonat: zahlOderNull(tarifWerte.grund),
            ...(tarifWerte.mode === "fix"
              ? { strompreis: rund(zahlOderNull(tarifWerte.preis) / 100) }
              : { beschaffung: zahlOderNull(tarifWerte.aufschlag) }),
          }),
        ],
        ["modul1", aendere(modul1, { paragraf14aModul1Aktiv: tarifWerte.p14a !== "nein" })],
        [
          "modul3",
          aendere(modul3, {
            paragraf14aAktiv: tarifWerte.p14a === "m13",
            ...(tarifWerte.mode === "dyn" ? { netzentgeltStandard: zahlOderNull(tarifWerte.netz) } : {}),
          }),
        ],
      ] as const) {
        ok = ok && (await sende(`api/perioden/${blockname}`, { perioden: perioden })).ok;
      }

      ok =
        ok &&
        (
          await sende("api/energySettings", {
            einspeiseverguetung: rund(zahlOderNull(tarifWerte.verguetung) / 100),
            eegRegelung: tarifWerte.eeg,
          })
        ).ok;
    } catch {
      ok = false;
    }

    setBusy(false);
    melde(
      ok
        ? { ok: true, text: "Der Tarif ist gespeichert." }
        : { ok: false, text: "Der Tarif wurde nicht vollständig gespeichert. Bitte noch einmal versuchen." },
    );
  };

  return (
    <Karte titel="Stromtarif">
      <Umschalter
        label="Tarifmodell"
        optionen={[
          { v: "fix", l: "Fester Preis" },
          { v: "dyn", l: "Börsenpreis" },
        ]}
        wert={tarifWerte.mode}
        onChange={(mode) => set({ mode })}
      />
      <div className="ui-abstand">
        <Formular>
          {tarifWerte.mode === "fix" ? (
            <ZahlFeld
              label="Arbeitspreis"
              einheit="ct/kWh"
              min={0}
              wert={tarifWerte.preis}
              onChange={(preis) => set({ preis })}
              hinweis="brutto, mit allen Abgaben"
            />
          ) : (
            <>
              <ZahlFeld
                label="Aufschlag des Anbieters"
                einheit="ct/kWh"
                min={0}
                wert={tarifWerte.aufschlag}
                onChange={(aufschlag) => set({ aufschlag })}
                hinweis="netto, zusätzlich zum Börsenpreis"
              />
              <ZahlFeld
                label="Netzentgelt"
                einheit="ct/kWh"
                min={0}
                wert={tarifWerte.netz}
                onChange={(netz) => set({ netz })}
                hinweis="netto, aus dem Preisblatt des Netzbetreibers"
              />
            </>
          )}
          <ZahlFeld
            label="Grundgebühr"
            einheit="€ im Monat"
            min={0}
            wert={tarifWerte.grund}
            onChange={(grund) => set({ grund })}
          />
          <ZahlFeld
            label="Einspeisevergütung"
            einheit="ct/kWh"
            min={0}
            wert={tarifWerte.verguetung}
            onChange={(verguetung) => set({ verguetung })}
            hinweis="ohne PV-Anlage unwichtig"
          />
          <WahlFeld
            label="PV-Anlage in Betrieb seit"
            wert={tarifWerte.eeg}
            optionen={[
              ["vor2502", "vor dem 25.2.2025"],
              ["ab2502", "ab dem 25.2.2025"],
            ]}
            onChange={(eeg) => set({ eeg })}
          />
          <WahlFeld
            label="Netzentgelt nach § 14a EnWG"
            wert={tarifWerte.p14a}
            optionen={[
              ["nein", "keine Ermäßigung"],
              ["m1", "Modul 1, fester Betrag"],
              ["m13", "Modul 1 und 3, je nach Uhrzeit"],
            ]}
            hinweis="für steuerbare Geräte wie Wallbox oder Wärmepumpe"
            onChange={(p14a) => set({ p14a })}
          />
        </Formular>
      </div>
      <p className="ui-neben ui-abstand">
        Beträge und Zeitfenster zu § 14a, Umlagen und Boni stehen auf der Seite{" "}
        <a href="#/energiekosten">Stromtarif & Zähler</a>.
      </p>
      <button type="button" className="ui-btn haupt ui-abstand" disabled={busy} onClick={speichern}>
        Tarif speichern
      </button>
    </Karte>
  );
}
