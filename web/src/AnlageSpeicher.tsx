// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Maße des Wärmespeichers: Volumen, Höhe der Fühler und Einbauhöhe des Heizstabs. Daraus folgt, wie viel Wärme im
// Speicher steckt und welchen Teil des Wassers der Heizstab erwärmt.

import { aendere, aktiv, teil, type Anlage, type Teil, type Wert } from "./anlage/modell";
import { lageVon } from "./anlage/schema";
import type { Setze } from "./AnlageTeile";
import { nf } from "./chartUtils";
import { Hinweisbox } from "./ui/Bausteine";
import { dfarbe, useDesign } from "./ui/design";
import { Formular, ZahlFeld } from "./ui/Formular";

const zahl = (v: Wert | undefined): number | null => (typeof v === "number" ? v : null);
const WH = 1.163;
const HUB = 40; // Wh je Liter und Kelvin, angenommene Erwärmung in K

// Alle Höhen sind in Prozent gespeichert. Ist die Höhe des Speichers bekannt, gibt man sie in Zentimetern ein.
function HoehenFeld({
  label,
  pct,
  hoehe,
  hinweis,
  onChange,
}: {
  label: string;
  pct: number | null;
  hoehe: number | null;
  hinweis?: string;
  onChange: (v: number | null) => void;
}) {
  const f = hoehe ? hoehe / 100 : 1;
  const r = (x: number, n: number) => Math.round(x * 10 ** n) / 10 ** n;
  return (
    <ZahlFeld
      label={label}
      einheit={hoehe ? "cm" : "%"}
      min={0}
      max={hoehe ?? 100}
      wert={pct == null ? "" : r(pct * f, 1)}
      hinweis={hinweis}
      onChange={(v) => onChange(v === "" ? null : Math.max(0, Math.min(100, r(v / f, 2))))}
    />
  );
}

const setzeWert = (setze: Setze, id: string, k: string, v: number | null) =>
  setze((a) => {
    const t = teil(a, id);
    return t ? aendere(a, id, { werte: { ...t.werte, [k]: v ?? "?" } }) : a;
  });

const staebe = (a: Anlage, s: Teil) =>
  aktiv(a).filter((t) => t.art === "heizstab" && t.ziele.some((z) => z.zu === s.id));

// Was der Heizstab erreicht: Er erwärmt nur das Wasser über sich.
function Reichweite({ s, h }: { s: Teil; h: Teil }) {
  const l = zahl(s.werte.liter);
  const pct = zahl(h.werte.einbau);
  const kw = zahl(h.werte.leistung);
  if (!l || pct == null) return null;
  const oben = (l * (100 - pct)) / 100;
  const kwh = (oben * WH * HUB) / 1000;
  return (
    <p className="ui-neben">
      {h.name} sitzt {pct < 34 ? "unten" : pct <= 66 ? "in der Mitte" : "oben"} und erwärmt die oberen {nf(oben, 0)} von{" "}
      {nf(l, 0)} Litern. Um sie um {HUB} °C zu erwärmen, braucht er {nf(kwh, 1)} kWh
      {kw ? `, also etwa ${nf(kwh / kw, 1)} Stunden` : ""}. Das Wasser darunter bleibt, wie es ist.
    </p>
  );
}

function Bild({ s, l }: { s: Teil; l: Teil[] }) {
  useDesign();
  const Y = (p: number) => 150 - (p / 100) * 136;
  const o = zahl(s.werte.fuehlerOben);
  const u = zahl(s.werte.fuehlerUnten);
  const h = l.map((t) => zahl(t.werte.einbau)).filter((x): x is number => x != null);
  const tief = h.length ? Math.min(...h) : null;
  const rot = dfarbe("#c8452f");
  const blau = dfarbe("#2f6fb5");
  return (
    <svg
      viewBox="0 0 250 162"
      width={250}
      height={162}
      role="img"
      aria-label="Speicher mit Fühlern und Heizstab"
      className="an-tankbild"
    >
      {tief != null && <path d={`M90 ${Y(tief)}V28q0-14 14-14h52q14 0 14 14V${Y(tief)}z`} fill={rot} opacity={0.16} />}
      <rect x={90} y={14} width={80} height={136} rx={14} fill="none" stroke="var(--c-text)" strokeWidth={2} />
      {h.map((p, i) => (
        <g key={i}>
          <path d={`M182 ${Y(p)}H110`} stroke={rot} strokeWidth={5} strokeLinecap="round" />
          <text x={190} y={Y(p) + 4} fontSize={12} fill="var(--c-text)">
            Heizstab
          </text>
        </g>
      ))}
      {(
        [
          ["oben", o],
          ["unten", u],
        ] as const
      ).map(
        ([n, p]) =>
          p != null && (
            <g key={n}>
              <circle cx={90} cy={Y(p)} r={5} fill={blau} />
              <text x={80} y={Y(p) + 4} fontSize={12} textAnchor="end" fill="var(--c-text)">
                Fühler {n}
              </text>
            </g>
          ),
      )}
    </svg>
  );
}

// Eingaben zur Geometrie, beim Speicher selbst.
export function SpeicherGeometrie({ a, t, setze }: { a: Anlage; t: Teil; setze: Setze }) {
  const w = t.werte;
  const set = (k: string) => (v: number | "" | null) => setzeWert(setze, t.id, k, v === "" ? null : v);
  const h = zahl(w.hoehe) || null;
  const l = staebe(a, t);
  const o = zahl(w.fuehlerOben);
  const u = zahl(w.fuehlerUnten);
  return (
    <>
      <h4 className="ui-zwischentitel">Maße</h4>
      <div className="an-geometrie">
        <Bild s={t} l={l} />
        <div>
          <Formular>
            <ZahlFeld
              label="Volumen"
              einheit="l"
              min={1}
              max={10000}
              wert={zahl(w.liter) ?? ""}
              hinweis="steht auf dem Typenschild"
              onChange={set("liter")}
            />
            <ZahlFeld
              label="Höhe des Speichers"
              einheit="cm"
              min={1}
              max={1000}
              wert={h ?? ""}
              hinweis="dann gibst du alle Höhen in cm ein, sonst in Prozent"
              onChange={set("hoehe")}
            />
            <HoehenFeld
              label="Oberer Fühler"
              pct={o}
              hoehe={h}
              hinweis="Höhe über dem Boden des Speichers"
              onChange={set("fuehlerOben")}
            />
            <HoehenFeld label="Unterer Fühler" pct={u} hoehe={h} onChange={set("fuehlerUnten")} />
            {l.map((x) => (
              <HoehenFeld
                key={x.id}
                label={l.length > 1 ? `Einbauhöhe ${x.name}` : "Einbauhöhe Heizstab"}
                pct={zahl(x.werte.einbau)}
                hoehe={h}
                hinweis={h ? undefined : "50 heißt genau in der Mitte"}
                onChange={(v) => setzeWert(setze, x.id, "einbau", v)}
              />
            ))}
            <ZahlFeld
              label="Wärme zählt ab"
              einheit="°C"
              min={0}
              max={60}
              wert={zahl(w.bezug) ?? 20}
              hinweis="kälteres Wasser gilt als leer"
              onChange={set("bezug")}
            />
          </Formular>
        </div>
      </div>
      {o != null && u != null && o <= u && (
        <Hinweisbox>Der obere Fühler muss höher sitzen als der untere. So zählen beide gleich.</Hinweisbox>
      )}
      {l.map((x) => (
        <Reichweite key={x.id} s={t} h={x} />
      ))}
      <p className="ui-neben">
        Aus Volumen, Fühlerhöhen und Temperaturen berechnet FLUX die Wärme im Speicher.
        {o == null || u == null ? " Ohne die Höhen zählen beide Fühler gleich viel." : ""}
      </p>
    </>
  );
}

// Einbauhöhe beim Heizstab. Es ist dieselbe Angabe wie beim Speicher.
export function HeizstabHoehe({ a, t, setze }: { a: Anlage; t: Teil; setze: Setze }) {
  const s = t.ziele.map((z) => teil(a, z.zu)).find((x) => x?.art === "speicher");
  if (!s) return null;
  const pct = zahl(t.werte.einbau);
  return (
    <>
      <h4 className="ui-zwischentitel">Wo sitzt er im Speicher?</h4>
      <Formular>
        <HoehenFeld
          label={`Einbauhöhe in „${s.name}“`}
          pct={pct}
          hoehe={zahl(s.werte.hoehe) || null}
          hinweis={
            zahl(s.werte.hoehe) ? "über dem Boden des Speichers" : "0 ist der Boden, 50 die Mitte, 100 der Deckel"
          }
          onChange={(v) => setzeWert(setze, t.id, "einbau", v)}
        />
      </Formular>
      {pct != null && <Reichweite s={s} h={t} />}
      {pct == null && (
        <p className="ui-neben">
          Ein Heizstab erwärmt nur das Wasser über sich. In der Mitte eingebaut ist das etwa die Hälfte.
        </p>
      )}
    </>
  );
}

// Kurztext für die Liste der Anschlüsse, etwa „Mitte“.
export const stabLage = (t: Teil): string => {
  const p = zahl(t.werte.einbau);
  return p == null ? "Höhe noch offen" : lageVon(p);
};
