// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Vorschau der Liveansicht in den Ersten Schritten, mit Beispielwerten. Jede Heizung lässt sich frei zusammenstellen.
// Gespeichert wird nichts.

import { useEffect, useState } from "react";
import { nf } from "./chartUtils";
import { GasheizungVorfuehrung } from "./GasheizungVorfuehrung";
import { LEER, rechneFuer, type KesselWerte } from "./gasheizungModell";
import { HausKarte } from "./HausKarte";
import type { KesselDaten } from "./KesselBild";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen } from "./ui/Bausteine";
import { DEMO_RAEUME, betrieb, demoWerte, f, hausWerte, leereWerte, type Werte } from "./WpSchema";
import {
  ERKLAERUNG,
  NAME,
  STOFF,
  UEBERGABE,
  VOLL,
  stimmig,
  variante,
  type Extra,
  type ExtraArt,
  type KesselArt,
  type KesselBau,
  type WpBau,
} from "./wpBau";

const WP: Record<string, [string, Partial<WpBau>]> = {
  mono: [NAME.mono, { quelle: "luft", bauform: "mono_aussen" }],
  innen: [NAME.innen, { quelle: "luft", bauform: "mono_innen" }],
  split: [NAME.split, { quelle: "luft", bauform: "split" }],
  hydro: [NAME.hydro, { quelle: "luft", bauform: "hydrosplit" }],
  sole: ["Erdreich (Sole)", { quelle: "sole", bauform: "mono_innen" }],
  wasser: ["Grundwasser", { quelle: "wasser", bauform: "mono_innen" }],
  nahwaerme: ["Kalte Nahwärme", { quelle: "nahwaerme", bauform: "mono_innen" }],
  abluft: ["Abluft", { quelle: "abluft", bauform: "mono_innen" }],
};

const wahlVon = (b: WpBau): string => {
  if (b.ohne) return "ohne";
  if (b.kessel) return b.kessel.art;
  if (variante(b) === "erde" || b.quelle === "abluft") return b.quelle ?? "sole";
  return variante(b);
};

// Beispielwerte eines Kessels: heizt, macht Warmwasser, Pause.
const NENN: Record<KesselArt, [number, number]> = {
  gas: [6.4, 17],
  fluessiggas: [6.4, 17],
  oel: [9, 18],
  pellets: [7.5, 14],
  scheitholz: [16, 18],
  hackschnitzel: [12, 19],
  fernwaerme: [5.6, 21],
  bhkw: [9.5, 9.5],
};

// Erfundene Werte eines Kessels für die Vorschau.
export function demoKessel(kb: KesselBau, bau: WpBau, tick: number): KesselDaten {
  const ww = bau.tank || kb.kombi;
  const p = [0, ...(ww ? [1] : []), 2][Math.floor(tick / 8) % (ww ? 3 : 2)];
  const s = Math.sin(tick / 3);
  const warm = bau.uebergabe === "heizkoerper" || bau.uebergabe === "gemischt";
  const an = p < 2;
  const kw = p === 2 ? 0 : NENN[kb.art][p] + 0.3 * s;
  const [vl, rl] = p === 1 ? [63, 49] : warm ? [51, 40] : [35, 29];
  const w: KesselWerte = {
    ...LEER,
    vorlauf: vl + 0.5 * s - (an ? 0 : 6),
    ruecklauf: rl + 0.4 * s,
    vorlaufSoll: vl,
    modulation:
      kb.art === "scheitholz" || kb.art === "fernwaerme" || kb.art === "bhkw" ? null : an ? Math.round(kw * 4.6) : 0,
    pumpe: an ? 55 : 0,
    aussen: 3.2,
    warmwasser: bau.tank ? 52 + 0.4 * s : null,
    brenner: an,
    machtWw: p === 1,
  };

  return {
    label: STOFF[kb.art].geraet,
    kw,
    heuteKosten: null,
    stromW: kb.art === "bhkw" && an ? 2600 : null,
    w,
    r: rechneFuer(kb.art, w, kw),
  };
}

// Beispielwerte der Bausteine. Im Sommer, also wenn die Wärmepumpe kühlt, kühlt auch die Klimaanlage und der Rest ruht.
const demoExtra = (art: ExtraArt, kuehlt: boolean, tick: number): Extra => {
  const s = Math.sin(tick / 3);
  const zapft = tick % 8 > 3;
  if (art === "klima") {
    return {
      art,
      typ: "single",
      anzahl: 1,
      w: Math.round(620 + 60 * s),
      an: true,
      modus: kuehlt ? "kuehlen" : "heizen",
    };
  }

  if (art === "dle") {
    return { art, typ: "elektronisch", anzahl: 1, w: zapft ? Math.round(14200 + 500 * s) : 0, an: zapft, modus: null };
  }
  if (art === "ofen") return { art, typ: "scheitholz", anzahl: 1, w: null, an: !kuehlt, modus: null };
  return { art, typ: "infrarot", anzahl: 1, w: kuehlt ? 0 : Math.round(1150 + 80 * s), an: !kuehlt, modus: null };
};

const BAUSTEINE: Array<[ExtraArt, string]> = [
  ["klima", "Klimaanlage"],
  ["ofen", "Ofen"],
  ["direkt", "Elektrische Direktheizung"],
  ["dle", "Durchlauferhitzer"],
];

// Vorschau der Liveansicht, in der sich verschiedene Heizungen ausprobieren lassen.
export function HausVorfuehrung({ start: eigen }: { start?: WpBau | null }) {
  const start = eigen ?? undefined;
  const [roh, setBau] = useState<WpBau>(() =>
    start ? { ...start, unpassend: undefined, uebergabe: start.uebergabe ?? "fussboden" } : VOLL,
  );
  const [tick, setTick] = useState(0);
  const [tag, setTag] = useState(false);
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1500);
    return () => window.clearInterval(id);
  }, []);
  const [wahl, setWahl] = useState<ExtraArt[]>(() => (start?.extras ?? []).map((e) => e.art));
  const aendere = (x: Partial<WpBau>) => {
    setBau((b) => stimmig({ ...b, ...x }));
    setTick(0);
  };
  const kb = roh.kessel ?? null;
  const v = variante(roh);
  const hatKombi = !!kb && ["gas", "fluessiggas", "oel"].includes(kb.art);
  const warm = demoWerte(tick, v !== "erde");
  const bau: WpBau = { ...roh, extras: wahl.map((a) => demoExtra(a, !kb && !roh.ohne && warm.kuehlen, tick)) };
  const raeume = DEMO_RAEUME.map((r) => (bau.raumregelung === "keine" ? { ...r, ventil: null } : r));
  const d = kb ? demoKessel(kb, bau, tick) : null;
  const voll = warm;
  const haus: Partial<Werte> = {
    raum: 21.5,
    raumAnzahl: 4,
    wwObenC: bau.tank ? voll.wwObenC : null,
    wwUntenC: bau.tank ? voll.wwUntenC : null,
    wwSpeicherKwh: bau.tank ? voll.wwSpeicherKwh : null,
    solarW: 420,
    solarThermPumpeW: voll.solarThermPumpeW,
    solarThermPumpeAn: voll.solarThermPumpeAn,
  };

  const w: Werte = bau.ohne
    ? { ...leereWerte(), aussen: 3.2, ...haus, heizstabW: 1800, heizstabAn: tick % 16 > 9 }
    : d
      ? hausWerte(d, haus)
      : bau.tank
        ? voll
        : {
            ...voll,
            dreiWege: 0,
            wwThermW: 0,
            heizThermW: voll.heizThermW || voll.wwThermW,
            heizElektrW: voll.heizElektrW || voll.wwElektrW,
            wwIst: null,
            wwObenC: null,
            wwUntenC: null,
            wwSpeicherKwh: null,
          };

  const b = betrieb(w, true);
  const waehle = (x: string) =>
    x === "ohne"
      ? (aendere({ ohne: true, kessel: null }), setWahl((l) => (l.some((a) => a !== "dle") ? l : [...l, "direkt"])))
      : aendere(
          WP[x]
            ? { ...WP[x][1], kessel: null, ohne: false }
            : { ohne: false, kessel: { art: x as KesselArt, brennwert: true, kombi: false, direkt: false } },
        );

  const feld = (label: string, wert: string, opt: Array<[string, string]>, set: (x: string) => void) => (
    <label className="er-wahl">
      <span className="ui-neben">{label}</span>
      <select className="ui-auswahl" aria-label={label} value={wert} onChange={(e) => set(e.target.value)}>
        {opt.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );

  const haken = (label: string, an: boolean, set: (x: boolean) => void, aus = false) => (
    <label style={{ display: "flex", gap: 8, alignItems: "center", opacity: aus ? 0.5 : 1 }}>
      <input type="checkbox" checked={an} disabled={aus} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
  );

  if (tag) {
    return (
      <>
        <Hinweisbox>Ein erfundener Wintertag mit deiner Zusammenstellung.</Hinweisbox>
        <GasheizungVorfuehrung bau={bau} onEnde={() => setTag(false)} />
      </>
    );
  }

  return (
    <>
      <Hinweisbox>
        So sieht später deine Liveansicht aus, dann mit echten Werten.{" "}
        {start ? "Voreingestellt ist, was du eingetragen hast. " : ""}Probiere hier ruhig andere Kombinationen aus,
        gespeichert wird davon nichts. Gezeichnet wird später, was unter <a href="#/anlage">Gebäude & Anlagen</a> steht.
      </Hinweisbox>
      {!!start?.unpassend?.length && (
        <Hinweisbox>
          Für deine Anlage gibt es noch kein eigenes Bild ({start.unpassend.join(", ")}). Die Liveansicht zeigt dann das
          Wärmeschema. Hier siehst du eine ähnliche Anlage.
        </Hinweisbox>
      )}
      <Karte
        titel="Zusammenstellen"
        rechts={
          kb?.art === "gas" && (
            <button type="button" className="ui-btn" onClick={() => setTag(true)}>
              Ganzer Tag
            </button>
          )
        }
      >
        <div style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))" }}>
          <label className="er-wahl">
            <span className="ui-neben">Wärmeerzeuger</span>
            <select
              className="ui-auswahl"
              aria-label="Wärmeerzeuger"
              value={wahlVon(bau)}
              onChange={(e) => waehle(e.target.value)}
            >
              <optgroup label="Wärmepumpe">
                {Object.entries(WP).map(([k, [l]]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Andere">
                {Object.entries(STOFF).map(([k, x]) => (
                  <option key={k} value={k}>
                    {x.geraet}
                  </option>
                ))}
              </optgroup>
              <option value="ohne">Keine Zentralheizung</option>
            </select>
          </label>
          {feld(
            "Warmwasser",
            bau.tank ? "tank" : kb?.kombi ? "kombi" : "ohne",
            [
              ["tank", "Speicher"],
              ...(hatKombi ? [["kombi", "Kombitherme, ohne Speicher"] as [string, string]] : []),
              ["ohne", "ohne Speicher"],
            ],
            (x) => aendere({ tank: x === "tank", ...(kb ? { kessel: { ...kb, kombi: x === "kombi" } } : {}) }),
          )}
          {!bau.ohne &&
            feld("Wärmeabgabe", bau.uebergabe ?? "fussboden", Object.entries(UEBERGABE), (x) =>
              aendere({ uebergabe: x }),
            )}
          {!bau.ohne &&
            feld(
              "Puffer",
              bau.puffer?.einbindung ?? "",
              [
                ["", "keiner"],
                ["ruecklauf", "klein, im Rücklauf"],
                ["vorlauf", "im Vorlauf"],
                ["parallel", "trennt Erzeuger und Heizkreise"],
              ],
              (x) =>
                aendere({ puffer: x ? { einbindung: x as "parallel", liter: x === "ruecklauf" ? 50 : 200 } : null }),
            )}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 22px", marginTop: 14 }}>
          {BAUSTEINE.map(([a, l]) => (
            <span key={a}>
              {haken(l, wahl.includes(a), (x) => setWahl((y) => (x ? [...y, a] : y.filter((z) => z !== a))))}
            </span>
          ))}
          {haken(
            "Solarthermie",
            bau.solar,
            (x) => aendere({ solar: x, ...(x ? {} : { solarHeizt: false }) }),
            !bau.tank,
          )}
          {!bau.ohne &&
            haken(
              "Solarthermie heizt mit (Kombispeicher)",
              !!bau.solarHeizt,
              (x) => aendere({ solarHeizt: x, ...(x ? { solar: true } : {}) }),
              !bau.tank,
            )}
          {haken("Heizstab im Speicher", bau.heizstab, (x) => aendere({ heizstab: x }), !bau.tank)}
          {!bau.ohne &&
            haken("Einzelraumregelung", bau.raumregelung !== "keine", (x) =>
              aendere({ raumregelung: x ? "einzelraum" : "keine" }),
            )}
          {hatKombi && kb && haken("Brennwertgerät", kb.brennwert, (x) => aendere({ kessel: { ...kb, brennwert: x } }))}
          {kb?.art === "fernwaerme" &&
            haken("mit Wärmetauscher", !kb.direkt, (x) => aendere({ kessel: { ...kb, direkt: !x } }))}
        </div>
      </Karte>
      {!bau.ohne && (
        <Kennzahlen>
          <Kennzahl label="Betrieb" wert={b.modus === "Standby" ? "Pause" : b.modus} />
          {d ? (
            <Kennzahl label={STOFF[kb!.art].kurz} wert={nf(d.kw ?? 0, 1)} einheit="kW" />
          ) : (
            <Kennzahl label="COP jetzt" wert={b.cop != null ? nf(b.cop, 1) : "–"} />
          )}
          {b.thermW != null && <Kennzahl label={b.kuehlen ? "Kälte" : "Wärme"} wert={f(b.thermW, 0)} einheit="W" />}
          {!d && <Kennzahl label="Strom" wert={f(b.elektrW, 0)} einheit="W" />}
        </Kennzahlen>
      )}
      <HausKarte
        bau={bau}
        w={w}
        ww={null}
        raeume={raeume}
        kessel={d ?? undefined}
        info={ERKLAERUNG[v] ? <p>{ERKLAERUNG[v]}</p> : undefined}
      />
    </>
  );
}
