// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zeichnet das Bild aus anlage/schema.ts. Ein Haus bekommt hier keine eigene Behandlung.

import { useMemo, useState } from "react";
import type { Anlage } from "./anlage/modell";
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
  k,
  titel,
  an,
  live,
  onWahl,
}: {
  k: Knoten;
  titel: string;
  an: boolean;
  live?: KnotenLive;
  onWahl?: (id: string) => void;
}) {
  const wahl = k.teil && onWahl ? () => onWahl(k.teil!) : undefined;
  const farbe = k.energie ? dfarbe(FARBEN[k.energie]) : "var(--c-bedienrand)";
  const mitte = k.x + k.w / 2;
  const y = k.ports ? k.y : k.y + (k.h - 48) / 2;
  const unter = live?.wert || k.unter;
  const laeuft = live?.an === true;
  return (
    <g
      role={wahl ? "button" : undefined}
      tabIndex={wahl ? 0 : undefined}
      aria-label={
        wahl ? (live ? `${k.titel}${live.wert ? `, ${live.wert}` : ""}` : `${k.titel} bearbeiten`) : undefined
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
      <title>{k.titel}</title>
      <rect
        x={k.x}
        y={k.y}
        width={k.w}
        height={k.h}
        rx={10}
        fill={an ? "var(--c-gewaehlt)" : "var(--c-karte)"}
        stroke={an || laeuft ? "var(--c-aktiv)" : farbe}
        strokeWidth={an || laeuft ? 2.2 : k.energie ? 2 : 1.4}
        strokeDasharray={k.geplant ? "6 4" : undefined}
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
      {k.marke && (
        <g>
          <rect
            x={k.x + k.w - 50}
            y={k.y - 13}
            width={44}
            height={17}
            rx={8.5}
            fill="var(--c-karte)"
            stroke={dfarbe(FARBEN.daten)}
            strokeWidth={1.2}
          />
          <text
            x={k.x + k.w - 28}
            y={k.y - 0.5}
            textAnchor="middle"
            fontSize={11}
            fontWeight={600}
            fill="var(--c-text)"
          >
            {k.marke}
          </text>
        </g>
      )}
      {k.ports?.map((p, i) => (
        <g key={p.id}>
          {p.art === "fehlt" && (
            <rect
              x={k.x + 5}
              y={k.y + 45 + i * 24}
              width={k.w - 10}
              height={22}
              rx={6}
              fill="var(--c-hinweis)"
              stroke="var(--c-hinweis-rand)"
            />
          )}
          <circle
            cx={k.x}
            cy={k.y + 56 + i * 24}
            r={3.5}
            fill={p.art === "belegt" ? "var(--c-text)" : "var(--c-karte)"}
            stroke="var(--c-text)"
            strokeWidth={1.2}
          />
          <text
            x={k.x + 11}
            y={k.y + 60 + i * 24}
            fontSize={12}
            fill={p.art === "fehlt" ? "var(--c-hinweis-text)" : p.art === "frei" ? "var(--c-neben)" : "var(--c-text)"}
            fontWeight={p.art === "fehlt" ? 650 : 400}
          >
            {kurz(p.l, 24)}
          </text>
        </g>
      ))}
    </g>
  );
}

// Am Handy stehen dieselben Spalten untereinander, die Leitungen werden zu Angaben im Kästchen.
function Liste({
  b,
  live,
  fluss,
  onWahl,
}: {
  b: Bild;
  live?: Map<string, KnotenLive>;
  fluss?: ReturnType<typeof fluesse>;
  onWahl?: (id: string) => void;
}) {
  const name = (id: string) => b.knoten.find((k) => k.id === id)!.titel;
  const stufen = [...new Set(b.knoten.map((k) => k.spalte))].sort((x, y) => x - y);
  return (
    <div className="an-schmal">
      {stufen.map((s) => (
        <div key={s}>
          {b.spalten[s]?.l && <div className="ui-neben">{b.spalten[s].l}</div>}
          <div className="an-karten">
            {b.knoten
              .filter((k) => k.spalte === s)
              .map((k) => {
                const l = live?.get(k.id);
                const wahl = k.teil && onWahl ? () => onWahl(k.teil!) : undefined;
                const Tag = wahl ? "button" : "div";
                const hin = b.kanten.filter((x) => x.von === k.id);
                return (
                  <Tag
                    key={k.id}
                    {...(wahl ? { type: "button" as const, onClick: wahl } : {})}
                    className={`an-karte${l?.an ? " laeuft" : ""}${k.geplant ? " geplant" : ""}`}
                    style={k.energie ? { borderColor: dfarbe(FARBEN[k.energie]) } : undefined}
                  >
                    <span className="an-karte-kopf">
                      <b>{k.titel}</b>
                      {k.marke && <span className="ui-marke">{k.marke}</span>}
                    </span>
                    {l?.wert ? (
                      <span className="an-karte-wert">{l.wert}</span>
                    ) : (
                      k.unter && <span className="ui-neben">{k.unter}</span>
                    )}
                    {l?.neben.map((x) => (
                      <span key={x} className="ui-neben">
                        {x}
                      </span>
                    ))}
                    {!live &&
                      k.ports?.map((p) => (
                        <span key={p.id} className={p.art === "fehlt" ? "ui-schlecht" : "ui-neben"}>
                          {p.l}
                        </span>
                      ))}
                    {hin.map((x) => {
                      const f = fluss?.get(x);
                      const port = b.knoten.find((y) => y.id === x.zu)?.ports?.find((p) => p.id === x.port);
                      return (
                        <span
                          key={`${x.zu}${x.port ?? ""}`}
                          className={`an-hin${f === 1 || f === -1 ? " laeuft" : ""}`}
                        >
                          <i style={{ background: dfarbe(FARBEN[x.farbe]) }} />
                          {f === -1 ? "von" : "an"} {name(x.zu)}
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
  b,
  titel,
  live,
  a,
  art,
  gewaehlt,
  onWahl,
}: {
  b: Bild;
  titel: string;
  live?: Live | null;
  a?: Anlage;
  art?: "waerme" | "strom";
  gewaehlt?: string | null;
  onWahl?: (id: string) => void;
}) {
  useDesign();
  if (!b.knoten.length) return <div className="ui-leer">Hier ist noch nichts eingetragen.</div>;
  const werte = live ? new Map(b.knoten.map((k) => [k.id, knotenLive(k, live)])) : undefined;
  const fluss = live && a && art ? fluesse(a, b, live, art) : undefined;
  const farben = [...new Set(b.kanten.map((x) => x.farbe))];
  return (
    <>
      <Liste b={b} live={werte} fluss={fluss} onWahl={onWahl} />
      <div className="an-bild an-breit">
        <svg
          viewBox={`0 0 ${b.w} ${b.h}`}
          style={{ minWidth: Math.min(b.w, 780) * 0.86, maxWidth: b.w * 1.1 }}
          role="group"
          aria-label={titel}
        >
          <defs>
            {farben.map((f) => (
              <marker
                key={f}
                id={`an-${f}`}
                viewBox="0 0 10 10"
                refX={9}
                refY={5}
                markerWidth={5.5}
                markerHeight={5.5}
                orient="auto-start-reverse"
              >
                <path d="M0 0L10 5L0 10z" fill={dfarbe(FARBEN[f])} />
              </marker>
            ))}
          </defs>
          {b.spalten.map(
            (s) =>
              s.l && (
                <text
                  key={`${s.x}|${s.y ?? 0}`}
                  x={s.x}
                  y={s.y ?? 16}
                  textAnchor={s.y ? "start" : "middle"}
                  fontSize={12}
                  fill="var(--c-neben)"
                >
                  {s.l}
                </text>
              ),
          )}
          {b.kanten.map((x) => (
            <path
              key={`${x.von}|${x.zu}|${x.port ?? ""}`}
              d={x.d}
              fill="none"
              stroke={dfarbe(FARBEN[x.farbe])}
              strokeWidth={x.farbe === "daten" ? 1.6 : 2}
              strokeDasharray={x.geplant ? "6 4" : x.farbe === "daten" ? "2 4" : undefined}
              opacity={fluss && x.farbe !== "daten" && !fluss.get(x) ? 0.38 : undefined}
              markerEnd={fluss?.get(x) === -1 ? undefined : `url(#an-${x.farbe})`}
              markerStart={
                fluss
                  ? fluss.get(x) === -1
                    ? `url(#an-${x.farbe})`
                    : undefined
                  : x.beide
                    ? `url(#an-${x.farbe})`
                    : undefined
              }
            />
          ))}
          {fluss &&
            b.kanten
              .filter((x) => fluss.get(x))
              .map((x) => (
                <path
                  key={`f${x.von}|${x.zu}`}
                  d={x.d}
                  className={`an-fluss${fluss.get(x) === -1 ? " rueck" : ""}`}
                  fill="none"
                  stroke={dfarbe(FARBEN[x.farbe])}
                  strokeWidth={4.5}
                  strokeLinecap="round"
                  strokeDasharray="1 13"
                />
              ))}
          {b.knoten.map((k) => (
            <Kasten
              key={k.id}
              k={k}
              titel={titelIm(b, k)}
              an={!!k.teil && k.teil === gewaehlt}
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
export function SchemaKlapp(p: {
  art?: "waerme" | "strom";
  a: Anlage;
  gewaehlt?: string | null;
  onWahl?: (id: string) => void;
}) {
  const [zeig, setZeig] = useState(() => !window.matchMedia("(max-width: 700px)").matches);
  return zeig ? (
    <AnlagenSchema {...p} />
  ) : (
    <button type="button" className="ui-btn an-schemaknopf" onClick={() => setZeig(true)}>
      Schema ansehen
    </button>
  );
}

export function AnlagenSchema({
  art: nur,
  a,
  gewaehlt,
  onWahl,
}: {
  art?: "waerme" | "strom";
  a: Anlage;
  gewaehlt?: string | null;
  onWahl?: (id: string) => void;
}) {
  const [v, setV] = useState<"waerme" | "strom">("waerme");
  const w = useMemo(() => waermeBild(a), [a]);
  const s = useMemo(() => stromBild(a), [a]);
  const art =
    nur ??
    (v === "waerme" && !w.knoten.length && s.knoten.length
      ? "strom"
      : v === "strom" && !s.knoten.length && w.knoten.length
        ? "waerme"
        : v);

  const b = art === "waerme" ? w : s;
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
            onChange={setV}
          />
        )
      }
    >
      <Zeichnung
        b={b}
        titel={art === "waerme" ? "Schema der Wärmeseite" : "Schema der Stromseite"}
        gewaehlt={gewaehlt}
        onWahl={onWahl}
      />
    </Karte>
  );
}
