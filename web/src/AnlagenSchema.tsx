// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zeichnet das Bild aus anlage/schema.ts. Ein Haus bekommt hier keine eigene Behandlung.

import { useMemo, useState } from "react";
import type { Anlage } from "../../server/src/gemeinsam/anlage/modell";
import { fluesse, knotenLive, type KnotenLive, type Live } from "./anlage/fluss";
import { stromBild, waermeBild, type Bild, type Knoten } from "./anlage/schema";
import { Karte, Umschalter } from "./ui/Bausteine";
import { dfarbe, useDesign } from "./ui/design";

const FARBEN: Record<string, string> = {
  strom: "#b98500",
  sonne: "#d99000",
  gas: "#8a6d00",
  fluessiggas: "#8a6d00",
  oel: "#7a4b2a",
  pellets: "#8b5a2b",
  holz: "#8b5a2b",
  kohle: "#555f66",
  wasserstoff: "#3b7f8c",
  fernwaerme: "#a8327d",
  brennstoff: "#8a6d00",
  waerme: "#d9601a",
  wasser: "#2f6fb5",
  luft: "#2a8a86",
  raumluft: "#2a8a86",
  abluft: "#2a8a86",
  erdwaerme: "#8a7355",
  grundwasser: "#2f6fb5",
  nahwaerme: "#a8327d",
  daten: "#6b7780",
};

const kurz = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

// Lange Namen mit gleichem Anfang („Speicher Marstek 2x“ und „… 4x“) unterscheiden sich erst am Ende, dann fällt die
// Mitte weg.
const BREIT = 19;

const ohneMitte = (t: string) => {
  const w = t.split(" ");
  const v: string[] = [];
  const h: string[] = [];
  while (w.length && [...v, w[0]].join(" ").length <= 11) v.push(w.shift()!);
  while (w.length && [...v, "…", w[w.length - 1], ...h].join(" ").length <= BREIT) h.unshift(w.pop()!);
  return h.length ? [...v, "…", ...h].join(" ") : `${t.slice(0, 9).trimEnd()} … ${t.slice(-6).trimStart()}`;
};

const titelIm = (b: Bild, k: Knoten) =>
  b.knoten.some((x) => x !== k && x.titel !== k.titel && kurz(x.titel, BREIT) === kurz(k.titel, BREIT))
    ? ohneMitte(k.titel)
    : kurz(k.titel, BREIT);

function Kasten({
  knoten,
  titel,
  aktiv,
  live,
  onWahl,
}: {
  knoten: Knoten;
  titel: string;
  aktiv: boolean;
  live?: KnotenLive;
  onWahl?: (id: string) => void;
}) {
  const wahl = knoten.teil && onWahl ? () => onWahl(knoten.teil!) : undefined;
  const farbe = knoten.energie ? dfarbe(FARBEN[knoten.energie]) : "var(--c-bedienrand)";
  const mitte = knoten.x + knoten.w / 2;
  const y = knoten.ports ? knoten.y : knoten.y + (knoten.h - 48) / 2;
  const unter = live?.wert || knoten.unter;
  const laeuft = live?.an === true;
  return (
    <g
      role={wahl ? "button" : undefined}
      tabIndex={wahl ? 0 : undefined}
      aria-label={
        wahl ? (live ? `${knoten.titel}${live.wert ? `, ${live.wert}` : ""}` : `${knoten.titel} bearbeiten`) : undefined
      }
      className={wahl ? "an-kasten" : undefined}
      onClick={wahl}
      onKeyDown={
        wahl &&
        ((e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            wahl();
          }
        })
      }
    >
      <title>{knoten.titel}</title>
      <rect
        x={knoten.x}
        y={knoten.y}
        width={knoten.w}
        height={knoten.h}
        rx={10}
        fill={aktiv ? "var(--c-gewaehlt)" : "var(--c-karte)"}
        stroke={aktiv || laeuft ? "var(--c-aktiv)" : farbe}
        strokeWidth={aktiv || laeuft ? 2.2 : knoten.energie ? 2 : 1.4}
        strokeDasharray={knoten.geplant ? "6 4" : undefined}
      />
      <text x={mitte} y={y + (unter ? 21 : 29)} textAnchor="middle" fontSize={14} fontWeight={650} fill="var(--c-text)">
        {titel}
      </text>
      {unter && (
        <text
          x={mitte}
          y={y + 37}
          textAnchor="middle"
          fontSize={live?.wert ? 13 : 12}
          fontWeight={live?.wert ? 650 : 400}
          fill={live?.wert ? "var(--c-text)" : "var(--c-neben)"}
        >
          {kurz(unter, 24)}
        </text>
      )}
      {knoten.marke && (
        <g>
          <rect
            x={knoten.x + knoten.w - 50}
            y={knoten.y - 13}
            width={44}
            height={17}
            rx={8.5}
            fill="var(--c-karte)"
            stroke={dfarbe(FARBEN.daten)}
            strokeWidth={1.2}
          />
          <text
            x={knoten.x + knoten.w - 28}
            y={knoten.y - 0.5}
            textAnchor="middle"
            fontSize={11}
            fontWeight={600}
            fill="var(--c-text)"
          >
            {knoten.marke}
          </text>
        </g>
      )}
      {knoten.ports?.map((port, i) => (
        <g key={port.id}>
          {port.art === "fehlt" && (
            <rect
              x={knoten.x + 5}
              y={knoten.y + 45 + i * 24}
              width={knoten.w - 10}
              height={22}
              rx={6}
              fill="var(--c-hinweis)"
              stroke="var(--c-hinweis-rand)"
            />
          )}
          <circle
            cx={knoten.x}
            cy={knoten.y + 56 + i * 24}
            r={3.5}
            fill={port.art === "belegt" ? "var(--c-text)" : "var(--c-karte)"}
            stroke="var(--c-text)"
            strokeWidth={1.2}
          />
          <text
            x={knoten.x + 11}
            y={knoten.y + 60 + i * 24}
            fontSize={12}
            fill={
              port.art === "fehlt" ? "var(--c-hinweis-text)" : port.art === "frei" ? "var(--c-neben)" : "var(--c-text)"
            }
            fontWeight={port.art === "fehlt" ? 650 : 400}
          >
            {kurz(port.l, 24)}
          </text>
        </g>
      ))}
    </g>
  );
}

// Am Handy stehen dieselben Spalten untereinander, die Leitungen werden zu Angaben im Kästchen.
function Liste({
  bild,
  live,
  fluss,
  onWahl,
}: {
  bild: Bild;
  live?: Map<string, KnotenLive>;
  fluss?: ReturnType<typeof fluesse>;
  onWahl?: (id: string) => void;
}) {
  const name = (id: string) => bild.knoten.find((k) => k.id === id)!.titel;
  const stufen = [...new Set(bild.knoten.map((k) => k.spalte))].sort((x, y) => x - y);
  return (
    <div className="an-schmal">
      {stufen.map((stufe) => (
        <div key={stufe}>
          {bild.spalten[stufe]?.l && <div className="ui-neben">{bild.spalten[stufe].l}</div>}
          <div className="an-karten">
            {bild.knoten
              .filter((k) => k.spalte === stufe)
              .map((knoten) => {
                const knotenLive = live?.get(knoten.id);
                const wahl = knoten.teil && onWahl ? () => onWahl(knoten.teil!) : undefined;
                const Tag = wahl ? "button" : "div";
                const hin = bild.kanten.filter((x) => x.von === knoten.id);
                return (
                  <Tag
                    key={knoten.id}
                    {...(wahl ? { type: "button" as const, onClick: wahl } : {})}
                    className={`an-karte${knotenLive?.an ? " laeuft" : ""}${knoten.geplant ? " geplant" : ""}`}
                    style={knoten.energie ? { borderColor: dfarbe(FARBEN[knoten.energie]) } : undefined}
                  >
                    <span className="an-karte-kopf">
                      <b>{knoten.titel}</b>
                      {knoten.marke && <span className="ui-marke">{knoten.marke}</span>}
                    </span>
                    {knotenLive?.wert ? (
                      <span className="an-karte-wert">{knotenLive.wert}</span>
                    ) : (
                      knoten.unter && <span className="ui-neben">{knoten.unter}</span>
                    )}
                    {knotenLive?.neben.map((x) => (
                      <span key={x} className="ui-neben">
                        {x}
                      </span>
                    ))}
                    {!live &&
                      knoten.ports?.map((p) => (
                        <span key={p.id} className={p.art === "fehlt" ? "ui-schlecht" : "ui-neben"}>
                          {p.l}
                        </span>
                      ))}
                    {hin.map((kante) => {
                      const kantenfluss = fluss?.get(kante);
                      const port = bild.knoten.find((y) => y.id === kante.zu)?.ports?.find((p) => p.id === kante.port);
                      return (
                        <span
                          key={`${kante.zu}${kante.port ?? ""}`}
                          className={`an-hin${kantenfluss === 1 || kantenfluss === -1 ? " laeuft" : ""}`}
                        >
                          <i style={{ background: dfarbe(FARBEN[kante.farbe]) }} />
                          {kantenfluss === -1 ? "von" : "an"} {name(kante.zu)}
                          {!live && port ? `, ${port.l}` : ""}
                        </span>
                      );
                    })}
                  </Tag>
                );
              })}
          </div>
        </div>
      ))}
    </div>
  );
}

// Ein Schema zeichnen. Mit `live` zeigt es aktuelle Werte und fließende Leitungen.
export function Zeichnung({
  bild,
  titel,
  live,
  anlage,
  art,
  gewaehlt,
  onWahl,
}: {
  bild: Bild;
  titel: string;
  live?: Live | null;
  anlage?: Anlage;
  art?: "waerme" | "strom";
  gewaehlt?: string | null;
  onWahl?: (id: string) => void;
}) {
  useDesign();
  if (!bild.knoten.length) return <div className="ui-leer">Hier ist noch nichts eingetragen.</div>;
  const werte = live ? new Map(bild.knoten.map((k) => [k.id, knotenLive(k, live)])) : undefined;
  const fluss = live && anlage && art ? fluesse(anlage, bild, live, art) : undefined;
  const farben = [...new Set(bild.kanten.map((x) => x.farbe))];
  return (
    <>
      <Liste bild={bild} live={werte} fluss={fluss} onWahl={onWahl} />
      <div className="an-bild an-breit">
        <svg
          viewBox={`0 0 ${bild.w} ${bild.h}`}
          style={{ minWidth: Math.min(bild.w, 780) * 0.86, maxWidth: bild.w * 1.1 }}
          role="group"
          aria-label={titel}
        >
          <defs>
            {farben.map((farbe) => (
              <marker
                key={farbe}
                id={`an-${farbe}`}
                viewBox="0 0 10 10"
                refX={9}
                refY={5}
                markerWidth={5.5}
                markerHeight={5.5}
                orient="auto-start-reverse"
              >
                <path d="M0 0L10 5L0 10z" fill={dfarbe(FARBEN[farbe])} />
              </marker>
            ))}
          </defs>
          {bild.spalten.map(
            (spalte) =>
              spalte.l && (
                <text
                  key={`${spalte.x}|${spalte.y ?? 0}`}
                  x={spalte.x}
                  y={spalte.y ?? 16}
                  textAnchor={spalte.y ? "start" : "middle"}
                  fontSize={12}
                  fill="var(--c-neben)"
                >
                  {spalte.l}
                </text>
              ),
          )}
          {bild.kanten.map((kante) => (
            <path
              key={`${kante.von}|${kante.zu}|${kante.port ?? ""}`}
              d={kante.d}
              fill="none"
              stroke={dfarbe(FARBEN[kante.farbe])}
              strokeWidth={kante.farbe === "daten" ? 1.6 : 2}
              strokeDasharray={kante.geplant ? "6 4" : kante.farbe === "daten" ? "2 4" : undefined}
              opacity={fluss && kante.farbe !== "daten" && !fluss.get(kante) ? 0.38 : undefined}
              markerEnd={fluss?.get(kante) === -1 ? undefined : `url(#an-${kante.farbe})`}
              markerStart={
                fluss
                  ? fluss.get(kante) === -1
                    ? `url(#an-${kante.farbe})`
                    : undefined
                  : kante.beide
                    ? `url(#an-${kante.farbe})`
                    : undefined
              }
            />
          ))}
          {fluss &&
            bild.kanten
              .filter((x) => fluss.get(x))
              .map((kante) => (
                <path
                  key={`f${kante.von}|${kante.zu}`}
                  d={kante.d}
                  className={`an-fluss${fluss.get(kante) === -1 ? " rueck" : ""}`}
                  fill="none"
                  stroke={dfarbe(FARBEN[kante.farbe])}
                  strokeWidth={4.5}
                  strokeLinecap="round"
                  strokeDasharray="1 13"
                />
              ))}
          {bild.knoten.map((k) => (
            <Kasten
              key={k.id}
              knoten={k}
              titel={titelIm(bild, k)}
              aktiv={!!k.teil && k.teil === gewaehlt}
              live={werte?.get(k.id)}
              onWahl={onWahl}
            />
          ))}
        </svg>
      </div>
    </>
  );
}

// Unter den Eingaben. Am Handy füllt das Schema den ganzen Bildschirm, dort erscheint es erst auf Wunsch.
export function SchemaKlapp(angaben: {
  art?: "waerme" | "strom";
  anlage: Anlage;
  gewaehlt?: string | null;
  onWahl?: (id: string) => void;
}) {
  const [zeig, setZeig] = useState(() => !window.matchMedia("(max-width: 700px)").matches);
  return zeig ? (
    <AnlagenSchema {...angaben} />
  ) : (
    <button type="button" className="ui-btn an-schemaknopf" onClick={() => setZeig(true)}>
      Schema ansehen
    </button>
  );
}

export function AnlagenSchema({
  art: nur,
  anlage,
  gewaehlt,
  onWahl,
}: {
  art?: "waerme" | "strom";
  anlage: Anlage;
  gewaehlt?: string | null;
  onWahl?: (id: string) => void;
}) {
  const [schemaArt, setSchemaArt] = useState<"waerme" | "strom">("waerme");
  const waermebild = useMemo(() => waermeBild(anlage), [anlage]);
  const strombild = useMemo(() => stromBild(anlage), [anlage]);
  const art =
    nur ??
    (schemaArt === "waerme" && !waermebild.knoten.length && strombild.knoten.length
      ? "strom"
      : schemaArt === "strom" && !strombild.knoten.length && waermebild.knoten.length
        ? "waerme"
        : schemaArt);

  const bild = art === "waerme" ? waermebild : strombild;
  return (
    <Karte
      titel={nur ? (nur === "waerme" ? "Wärmeschema" : "Stromschema") : "Schema"}
      info={
        <p>
          Das Bild entsteht aus deinen Angaben. Gestrichelt ist, was erst geplant ist.{" "}
          {nur !== "waerme" &&
            "Im Stromschema stehen Messdaten und Steuerbefehle in einer eigenen Zeile. Geräte mit der Marke § 14a oder § 9 darf der Netzbetreiber über die Steuerbox begrenzen. "}
          {onWahl ? "Tippe auf ein Gerät, um es zu bearbeiten." : ""}
        </p>
      }
      rechts={
        !nur && (
          <Umschalter
            label="Ansicht"
            optionen={[
              { v: "waerme" as const, l: "Wärme" },
              { v: "strom" as const, l: "Strom" },
            ]}
            wert={art}
            onChange={setSchemaArt}
          />
        )
      }
    >
      <Zeichnung
        bild={bild}
        titel={art === "waerme" ? "Schema der Wärmeseite" : "Schema der Stromseite"}
        gewaehlt={gewaehlt}
        onWahl={onWahl}
      />
    </Karte>
  );
}
