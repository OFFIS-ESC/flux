// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Maße des Wärmespeichers: Volumen, Höhe der Fühler und Einbauhöhe des Heizstabs. Daraus folgt, wie viel Wärme im
// Speicher steckt und welchen Teil des Wassers der Heizstab erwärmt.

import { aendere, aktiv, teil, type Anlage, type Teil, type Wert } from "../../../server/src/gemeinsam/anlage/modell";
import { lageVon } from "./schema";
import type { Setze } from "./AnlageTeile";
import { zahlText } from "../ui/chartUtils";
import { Hinweisbox } from "../ui/Bausteine";
import { dfarbe, useDesign } from "../ui/design";
import { Formular, ZahlFeld } from "../ui/Formular";

const zahl = (v: Wert | undefined): number | null => (typeof v === "number" ? v : null);
const WH_JE_LITER_K = 1.163;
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
  const hoeheMeter = hoehe ? hoehe / 100 : 1;
  const runde = (x: number, n: number) => Math.round(x * 10 ** n) / 10 ** n;
  return (
    <ZahlFeld
      label={label}
      einheit={hoehe ? "cm" : "%"}
      min={0}
      max={hoehe ?? 100}
      wert={pct == null ? "" : runde(pct * hoeheMeter, 1)}
      hinweis={hinweis}
      onChange={(v) => onChange(v === "" ? null : Math.max(0, Math.min(100, runde(v / hoeheMeter, 2))))}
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
function Reichweite({ speicher, heizstab }: { speicher: Teil; heizstab: Teil }) {
  const liter = zahl(speicher.werte.liter);
  const pct = zahl(heizstab.werte.einbau);
  const kw = zahl(heizstab.werte.leistung);
  if (!liter || pct == null) return null;
  const oben = (liter * (100 - pct)) / 100;
  const kwh = (oben * WH_JE_LITER_K * HUB) / 1000;
  return (
    <p className="ui-neben">
      {heizstab.name} sitzt {pct < 34 ? "unten" : pct <= 66 ? "in der Mitte" : "oben"} und erwärmt die oberen{" "}
      {zahlText(oben, 0)} von {zahlText(liter, 0)} Litern. Um sie um {HUB} °C zu erwärmen, braucht er {zahlText(kwh, 1)}{" "}
      kWh
      {kw ? `, also etwa ${zahlText(kwh / kw, 1)} Stunden` : ""}. Das Wasser darunter bleibt, wie es ist.
    </p>
  );
}

function Bild({ teil, teile }: { teil: Teil; teile: Teil[] }) {
  useDesign();
  const yVon = (p: number) => 150 - (p / 100) * 136;
  const oben = zahl(teil.werte.fuehlerOben);
  const unten = zahl(teil.werte.fuehlerUnten);
  const heizstaebe = teile.map((t) => zahl(t.werte.einbau)).filter((x): x is number => x != null);
  const tief = heizstaebe.length ? Math.min(...heizstaebe) : null;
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
      {tief != null && (
        <path d={`M90 ${yVon(tief)}V28q0-14 14-14h52q14 0 14 14V${yVon(tief)}z`} fill={rot} opacity={0.16} />
      )}
      <rect x={90} y={14} width={80} height={136} rx={14} fill="none" stroke="var(--c-text)" strokeWidth={2} />
      {heizstaebe.map((p, i) => (
        <g key={i}>
          <path d={`M182 ${yVon(p)}H110`} stroke={rot} strokeWidth={5} strokeLinecap="round" />
          <text x={190} y={yVon(p) + 4} fontSize={12} fill="var(--c-text)">
            Heizstab
          </text>
        </g>
      ))}
      {(
        [
          ["oben", oben],
          ["unten", unten],
        ] as const
      ).map(
        ([n, p]) =>
          p != null && (
            <g key={n}>
              <circle cx={90} cy={yVon(p)} r={5} fill={blau} />
              <text x={80} y={yVon(p) + 4} fontSize={12} textAnchor="end" fill="var(--c-text)">
                Fühler {n}
              </text>
            </g>
          ),
      )}
    </svg>
  );
}

// Eingaben zur Geometrie, beim Speicher selbst.
export function SpeicherGeometrie({ anlage, teil, setze }: { anlage: Anlage; teil: Teil; setze: Setze }) {
  const werte = teil.werte;
  const set = (k: string) => (v: number | "" | null) => setzeWert(setze, teil.id, k, v === "" ? null : v);
  const hoehe = zahl(werte.hoehe) || null;
  const teile = staebe(anlage, teil);
  const oben = zahl(werte.fuehlerOben);
  const unten = zahl(werte.fuehlerUnten);
  return (
    <>
      <h4 className="ui-zwischentitel">Maße</h4>
      <div className="an-geometrie">
        <Bild teil={teil} teile={teile} />
        <div>
          <Formular>
            <ZahlFeld
              label="Volumen"
              einheit="l"
              min={1}
              max={10000}
              wert={zahl(werte.liter) ?? ""}
              hinweis="steht auf dem Typenschild"
              onChange={set("liter")}
            />
            <ZahlFeld
              label="Höhe des Speichers"
              einheit="cm"
              min={1}
              max={1000}
              wert={hoehe ?? ""}
              hinweis="dann gibst du alle Höhen in cm ein, sonst in Prozent"
              onChange={set("hoehe")}
            />
            <HoehenFeld
              label="Oberer Fühler"
              pct={oben}
              hoehe={hoehe}
              hinweis="Höhe über dem Boden des Speichers"
              onChange={set("fuehlerOben")}
            />
            <HoehenFeld label="Unterer Fühler" pct={unten} hoehe={hoehe} onChange={set("fuehlerUnten")} />
            {teile.map((x) => (
              <HoehenFeld
                key={x.id}
                label={teile.length > 1 ? `Einbauhöhe ${x.name}` : "Einbauhöhe Heizstab"}
                pct={zahl(x.werte.einbau)}
                hoehe={hoehe}
                hinweis={hoehe ? undefined : "50 heißt genau in der Mitte"}
                onChange={(v) => setzeWert(setze, x.id, "einbau", v)}
              />
            ))}
            <ZahlFeld
              label="Wärme zählt ab"
              einheit="°C"
              min={0}
              max={60}
              wert={zahl(werte.bezug) ?? 20}
              hinweis="kälteres Wasser gilt als leer"
              onChange={set("bezug")}
            />
          </Formular>
        </div>
      </div>
      {oben != null && unten != null && oben <= unten && (
        <Hinweisbox>Der obere Fühler muss höher sitzen als der untere. So zählen beide gleich.</Hinweisbox>
      )}
      {teile.map((x) => (
        <Reichweite key={x.id} speicher={teil} heizstab={x} />
      ))}
      <p className="ui-neben">
        Aus Volumen, Fühlerhöhen und Temperaturen berechnet FLUX die Wärme im Speicher.
        {oben == null || unten == null ? " Ohne die Höhen zählen beide Fühler gleich viel." : ""}
      </p>
    </>
  );
}

// Einbauhöhe beim Heizstab. Es ist dieselbe Angabe wie beim Speicher.
export function HeizstabHoehe({ anlage, heizstab, setze }: { anlage: Anlage; heizstab: Teil; setze: Setze }) {
  const speicher = heizstab.ziele.map((z) => teil(anlage, z.zu)).find((x) => x?.art === "speicher");
  if (!speicher) return null;
  const pct = zahl(heizstab.werte.einbau);
  return (
    <>
      <h4 className="ui-zwischentitel">Wo sitzt er im Speicher?</h4>
      <Formular>
        <HoehenFeld
          label={`Einbauhöhe in „${speicher.name}“`}
          pct={pct}
          hoehe={zahl(speicher.werte.hoehe) || null}
          hinweis={
            zahl(speicher.werte.hoehe)
              ? "über dem Boden des Speichers"
              : "0 ist der Boden, 50 die Mitte, 100 der Deckel"
          }
          onChange={(v) => setzeWert(setze, heizstab.id, "einbau", v)}
        />
      </Formular>
      {pct != null && <Reichweite speicher={speicher} heizstab={heizstab} />}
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
