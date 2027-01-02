// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Visualisierung“: helle oder dunkle Ansicht, Größe der Bedienelemente, Farben und Menü.

import { darf, useIch } from "../rahmen/rechte";
import { useCallback, useEffect, useState } from "react";
import { FONT_SIZE_DEFAULTS, FONT_TYPES, applyFontSizes, type FontSizeConfig } from "../ui/fontSizes";
import { applyMenuConfig, buildItems, type MenuNode } from "../rahmen/Menu";
import { MenuEditor, menueKonfig, neueGruppe } from "../rahmen/MenuEditor";
import type { FullState } from "../types";
import { DesignWahl, GroessenWahl, Hinweisbox, Karte, Meldung, Seite, type Rueckmeldung } from "../ui/Bausteine";
import { SpeicherLeiste } from "../ui/entwurf";
import { Formular, ZahlFeld } from "../ui/Formular";
import { sende } from "../rahmen/server";

// Standardfarben, gleich mit ENERGY_DEFAULTS im Server.
const FARBEN = {
  vizColorVerbrauchGesamt: ["#2563eb", "Verbrauch gesamt"],
  vizColorVerbrauchPv: ["#f2c200", "Verbrauch aus PV"],
  vizColorVerbrauchSpeicher: ["#1f6b3b", "Verbrauch aus Speicher"],
  vizColorNetzbezug: ["#595959", "Netzbezug"],
  vizColorEinspeisungGesamt: ["#111111", "Einspeisung gesamt"],
  vizColorEinspeisungPv: ["#b8b8b8", "Einspeisung aus PV"],
  vizColorEinspeisungSpeicher: ["#d2691e", "Einspeisung aus Speicher"],
  vizColorSpotPositiv: ["#2d6a00", "Börsenpreis über null"],
  vizColorSpotNegativ: ["#c0152f", "Börsenpreis unter null"],
} as const;

type Farbe = keyof typeof FARBEN;
const KEYS = Object.keys(FARBEN) as Farbe[];
const SCHRIFT = ["diagram-value", "diagram-text", "small", "tiny", "nav", "body"];

const NAMEN: Record<string, string> = {
  "diagram-value": "Messwerte in der Gesamtansicht",
  "diagram-text": "Große Texte in der Gesamtansicht",
  small: "Kacheln in der Gesamtansicht",
  tiny: "Kleine Angaben in Kacheln",
  nav: "Menü am Rechner",
  body: "Untermenü am Rechner",
};

interface Entwurf {
  farben?: Record<Farbe, string>;
  schrift?: FontSizeConfig;
  menue?: MenuNode[] | "standard";
}

// Im Editor stehen alle Seiten, auch solche, für die gerade ein Gerät fehlt.
const STANDARD = () => buildItems(null);

const Geraet = () => (
  <>
    <Karte titel="Helle oder dunkle Ansicht">
      <div style={{ maxWidth: 360 }}>
        <DesignWahl />
      </div>
      <p className="ui-neben ui-abstand">
        Automatisch folgt der Einstellung des Geräts. Gilt nur auf diesem Gerät und sofort.
      </p>
    </Karte>
    <Karte titel="Größe der Bedienelemente">
      <div style={{ maxWidth: 360 }}>
        <GroessenWahl />
      </div>
      <p className="ui-neben ui-abstand">Gilt nur auf diesem Gerät und sofort.</p>
    </Karte>
  </>
);

// Farben und Menü gelten für alle, das ändern nur Verwalter. Ansicht und Größe stellt jeder für sein Gerät ein.
export function VisualisierungPage({ state }: { state: FullState }) {
  const n = useIch();
  return darf("verwalten", undefined, n) ? (
    <Alles state={state} />
  ) : (
    <Seite titel="Visualisierung">
      <Geraet />
    </Seite>
  );
}

function Alles({ state }: { state: FullState }) {
  const einstellungen = state.settings;
  const [entwurf, setEntwurf] = useState<Entwurf | null>(null);
  const [menue, setMenue] = useState<MenuNode[] | null>(null);
  const [fehler, setFehler] = useState(false);
  const [busy, setBusy] = useState(false);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const lade = useCallback(async () => {
    setFehler(false);
    try {
      const r = await fetch("api/menu");
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error();
      setMenue(applyMenuConfig(STANDARD(), j.config ?? null, true));
    } catch {
      setFehler(true);
    }
  }, []);

  useEffect(() => {
    void lade();
  }, [lade]);

  const setze = (p: Entwurf) => setEntwurf({ ...entwurf, ...p });
  const farben =
    entwurf?.farben ??
    (Object.fromEntries(KEYS.map((k) => [k, einstellungen[k] ?? FARBEN[k][0]])) as Record<Farbe, string>);
  const schrift: FontSizeConfig = entwurf?.schrift ?? { ...FONT_SIZE_DEFAULTS, ...einstellungen.fontSizes };
  const baum = entwurf?.menue === "standard" ? STANDARD() : (entwurf?.menue ?? menue);
  const setzeSchrift = (k: string, f: "desktop" | "mobile", v: number | "") => {
    if (v !== "") setze({ schrift: { ...schrift, [k]: { ...(schrift[k] ?? FONT_SIZE_DEFAULTS[k]), [f]: v } } });
  };

  const speichern = async () => {
    if (!entwurf) return;
    setBusy(true);
    let ergebnis: any = { ok: true };
    // Nur die Felder dieser Seite senden, damit keine Tarifdaten überschrieben werden.
    if (entwurf.farben || entwurf.schrift) {
      ergebnis = await sende("api/energySettings", {
        ...entwurf.farben,
        ...(entwurf.schrift && { fontSizes: entwurf.schrift }),
      });
    }

    if (ergebnis.ok && entwurf.schrift) applyFontSizes(entwurf.schrift);
    if (ergebnis.ok && entwurf.menue) {
      ergebnis =
        entwurf.menue === "standard"
          ? await sende("api/menu", undefined, "DELETE")
          : await sende("api/menu", { config: menueKonfig(entwurf.menue, STANDARD()) });
      if (ergebnis.ok) {
        await lade();
        window.dispatchEvent(new Event("menuconfigchanged"));
      }
    }

    if (ergebnis.ok) setEntwurf(null);
    setMeldung(
      ergebnis.ok
        ? { ok: true, text: "Gespeichert." }
        : { ok: false, text: `Nicht vollständig gespeichert: ${ergebnis.error}` },
    );
    setBusy(false);
  };

  const schriftFelder = (keys: string[]) =>
    keys.map((schriftId) => {
      const schriftart = FONT_TYPES.find((x) => x.key === schriftId)!;
      const gewaehlt = schrift[schriftId] ?? FONT_SIZE_DEFAULTS[schriftId];
      const standard = FONT_SIZE_DEFAULTS[schriftId];
      const beschriftung = NAMEN[schriftId] ?? schriftart.label;
      return (
        <div key={schriftId} className="ui-wahlzeile">
          <div className="ui-schritt-text">
            <div>{beschriftung}</div>
            <div className="ui-neben">
              Standard {standard.desktop} und {standard.mobile} px
            </div>
          </div>
          <Formular eng>
            <ZahlFeld
              label="Rechner"
              einheit="px"
              min={8}
              max={48}
              wert={gewaehlt.desktop}
              onChange={(v) => setzeSchrift(schriftId, "desktop", v)}
            />
            <ZahlFeld
              label="Handy"
              einheit="px"
              min={8}
              max={48}
              wert={gewaehlt.mobile}
              onChange={(v) => setzeSchrift(schriftId, "mobile", v)}
            />
          </Formular>
        </div>
      );
    });

  return (
    <Seite titel="Visualisierung">
      <Geraet />
      <Karte
        titel="Farben in Diagrammen"
        rechts={
          <button
            type="button"
            className="ui-btn"
            onClick={() =>
              setze({ farben: Object.fromEntries(KEYS.map((k) => [k, FARBEN[k][0]])) as Record<Farbe, string> })
            }
          >
            Standardfarben
          </button>
        }
      >
        <div className="ui-farben">
          {KEYS.map((k) => (
            <label key={k} className="ui-farbwahl">
              <input
                type="color"
                value={farben[k]}
                onChange={(e) => setze({ farben: { ...farben, [k]: e.target.value } })}
              />
              <span>{FARBEN[k][1]}</span>
            </label>
          ))}
        </div>
      </Karte>
      <Karte
        titel="Menü"
        info={
          <p>
            Tippe auf einen Eintrag, um ihn zu verschieben, oder auf eine Gruppe, um sie umzubenennen. Der Schalter
            blendet einen Eintrag aus, die Seite bleibt über ihre Adresse erreichbar. Seiten, für die noch das Gerät
            fehlt, erscheinen von selbst, sobald es eingerichtet ist. Du kannst sie auch schon vorher einblenden. Beim
            Auflösen einer Gruppe rücken ihre Einträge eine Ebene höher.
          </p>
        }
        rechts={
          baum ? (
            <span className="ui-reihe">
              <button type="button" className="ui-btn" onClick={() => setze({ menue: [...baum, neueGruppe()] })}>
                Neue Gruppe
              </button>
              <button type="button" className="ui-btn" onClick={() => setze({ menue: "standard" })}>
                Standardmenü
              </button>
            </span>
          ) : undefined
        }
      >
        {fehler ? (
          <Hinweisbox art="fehler">
            Das Menü konnte nicht geladen werden.{" "}
            <button type="button" className="ui-btn" onClick={lade}>
              Erneut versuchen
            </button>
          </Hinweisbox>
        ) : !baum ? (
          <div className="ui-leer">Wird geladen …</div>
        ) : (
          <MenuEditor nodes={baum} onChange={(menue) => setze({ menue })} />
        )}
      </Karte>
      <details className="ui-karte ui-klapp">
        <summary>Schriftgrößen</summary>
        <p className="ui-neben">Die übrigen Seiten richten sich nach der Größe der Bedienelemente.</p>
        {schriftFelder(SCHRIFT)}
        <button
          type="button"
          className="ui-btn"
          style={{ marginTop: 10 }}
          onClick={() => setze({ schrift: structuredClone(FONT_SIZE_DEFAULTS) })}
        >
          Standardgrößen
        </button>
      </details>
      <SpeicherLeiste offen={!!entwurf} busy={busy} onSpeichern={speichern} onVerwerfen={() => setEntwurf(null)} />
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
