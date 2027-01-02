// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Live-Schema: das Haus mit Wasserkreis, Heizkreis, Warmwasser, Sonne und Räumen.
import { zahlText } from "../ui/chartUtils";
import { mitNachkomma, watttext, STROM } from "./SchemaGeraet";
import { type Schemabild, WARM, KALT, INAKTIV } from "./schemaLage";
import { WENDEL, raumAuswahl } from "./wpBau";

export const VERL = "#b05a5a"; // Verluste

// ---- Zeichnung ------------------------------------------------------------------
// Ein Bild für alle Bauarten und Erzeuger: Kältekreis, Wasserkreis und Haus sind dieselben Teile, nur die Hülle darum
// und die Wärmequelle links wechseln. Wo was steht, sagt mass() in wpBau.ts. Gezeichnet wird nur, was es im Haus gibt.
const SPRITZ = [0, 45, 90, 135, 180, 225, 270, 315];

// Gehäuse der Geräte, innen und außen.
function geraetehuellen(schema: Schemabild) {
  const { masse, titelLinks, kesselbau, titelKessel, titelInnen, drin, oben, werte } = schema;
  return (
    <>
      {masse.aussen && (
        <>
          <rect
            x={masse.aussen[0]}
            y="98"
            width={masse.aussen[1] - masse.aussen[0]}
            height="362"
            rx="14"
            className="wpf-box"
          />
          <text x={masse.v === "mono" ? 310 : (masse.aussen[0] + masse.aussen[1]) / 2} y="120" className="wpf-cap">
            {titelLinks}
          </text>
        </>
      )}
      {masse.innen && (
        <>
          <rect
            x={masse.innen[0]}
            y="98"
            width={masse.innen[1] - masse.innen[0]}
            height="362"
            rx="14"
            className="wpf-box innen"
          />
          <text x={(masse.innen[0] + masse.innen[1]) / 2} y="119" className="wpf-cap">
            {kesselbau ? titelKessel : titelInnen}
          </text>
        </>
      )}
      <text x={drin ? masse.links + 8 : 46} y="82" className="wpf-aussen">
        {drin ? (
          <>
            <tspan x={masse.links + 8} y={oben + 28}>
              Außentemperatur
            </tspan>
            <tspan x={masse.links + 8} y={oben + 48}>
              {mitNachkomma(werte?.aussen)} °C
            </tspan>
          </>
        ) : (
          `Außentemperatur ${mitNachkomma(werte?.aussen)} °C`
        )}
      </text>
    </>
  );
}

// Wasserkreis vom Wärmetauscher bis zum Umschaltventil.
export function wasserkreis(schema: Schemabild) {
  const {
    kesselbau,
    zustand,
    speicherX,
    masse,
    umkehr,
    abtauen,
    kuehlen,
    vlPfad,
    imHaus,
    farben,
    rohr,
    mitWp,
    eng,
    fluss,
    spitzeW,
    werte,
    drin,
    rlPfad,
    rohrR,
    engR,
    spitzeR,
    pumpe,
    dauer,
    dreht,
  } = schema;
  return (
    <>
      {(!kesselbau || zustand.thermW != null) && (
        <>
          <text
            x={speicherX + (masse.v === "hydro" ? 14 : 24)}
            y="296"
            className="wpf-sm wpf-l"
            fill={umkehr ? KALT : WARM}
          >
            {abtauen ? "aus Heizkreis" : kuehlen ? "Kühlung" : "Wärme"}
          </text>
          <text
            x={speicherX + (masse.v === "hydro" ? 14 : 24)}
            y="311"
            className="wpf-sm wpf-l"
            fill={umkehr ? KALT : WARM}
          >
            {watttext(zustand.thermW)}
          </text>
        </>
      )}
      <path d={vlPfad(702)} className="wpf-pipe" stroke={imHaus ? farben.vl : INAKTIV} style={{ strokeWidth: rohr }} />
      {imHaus && (
        <path
          d={vlPfad(mitWp ? 688 : 702)}
          className="wpf-flow"
          stroke={farben.vlOv}
          style={{ strokeWidth: eng, ...fluss }}
          markerEnd={mitWp ? spitzeW : undefined}
        />
      )}
      <text
        x={masse.v === "mono" ? 618 : masse.v === "hydro" ? 690 : 646}
        y="216"
        className="wpf-lbl wpf-r"
        fill={farben.vl}
      >
        Vorlauf {mitNachkomma(werte?.vorlauf)} °C
      </text>
      {werte?.spreizung != null && (
        <text
          x={masse.v === "mono" || drin ? 584 : masse.v === "hydro" ? 626 : 612}
          y={masse.v === "hydro" ? 296 : 334}
          className="wpf-sm2"
        >
          ΔT = {mitNachkomma(werte.spreizung)} K
        </text>
      )}
      <path d={rlPfad(0)} className="wpf-pipe" stroke={imHaus ? farben.rl : INAKTIV} style={{ strokeWidth: rohrR }} />
      {imHaus && (
        <path
          d={rlPfad(8)}
          className="wpf-flow"
          stroke={farben.rlOv}
          style={{ strokeWidth: engR, ...fluss }}
          markerEnd={spitzeR}
        />
      )}
      {masse.v === "mono" || drin ? (
        <text x="620" y="356" className="wpf-lbl wpf-r" fill={farben.rl}>
          Rücklauf {mitNachkomma(werte?.ruecklauf)} °C
        </text>
      ) : (
        <text x={masse.rueck - 10} y="486" className="wpf-lbl wpf-r" fill={farben.rl}>
          Rücklauf {mitNachkomma(werte?.ruecklauf)} °C
        </text>
      )}
      {pumpe(masse.pumpe, 372, 14, imHaus && dauer > 0, dreht(Math.max(0.5, dauer / 2), true))}
      {masse.v === "mono" || drin ? (
        <>
          <text x={masse.pumpe} y="400" className="wpf-sm">
            Pumpe{werte?.durchfluss != null ? ` ${mitNachkomma(werte.durchfluss)} l/min` : ""}
          </text>
          {werte?.pumpeW != null && (
            <text x={masse.pumpe} y="415" className="wpf-xs">
              {watttext(werte.pumpeW)}
            </text>
          )}
        </>
      ) : (
        <>
          <text x={masse.pumpe} y="402" className="wpf-sm">
            Pumpe
          </text>
          {werte?.durchfluss != null && (
            <text x={masse.pumpe} y="418" className="wpf-sm">
              {mitNachkomma(werte.durchfluss)} l/min
            </text>
          )}
          {werte?.pumpeW != null && (
            <text x={masse.pumpe} y="434" className="wpf-xs">
              {watttext(werte.pumpeW)}
            </text>
          )}
        </>
      )}
    </>
  );
}

// Sonne am Himmel und die solare Einstrahlung in das Haus.
export function sonnenschein(schema: Schemabild) {
  const { sonne, bau, solarAktiv, dy, dach, werte, flach } = schema;
  return (
    <>
      {(sonne || (bau.solar && solarAktiv)) && (
        <g transform={`translate(0 ${dy})`}>
          <circle cx="1012" cy="52" r="14" className="wpf-sun" />
          {SPRITZ.map((winkel) => {
            const bogen = (winkel * Math.PI) / 180;
            return (
              <line
                key={winkel}
                x1={1012 + 18 * Math.cos(bogen)}
                y1={52 + 18 * Math.sin(bogen)}
                x2={1012 + 25 * Math.cos(bogen)}
                y2={52 + 25 * Math.sin(bogen)}
                className="wpf-sunray"
              />
            );
          })}
          {bau.solar && (
            <path d={`M1036,60 L1106,${dach(1106) - dy - 18}`} className="wpf-solar" markerEnd="url(#wpf-as)" />
          )}
          <path d="M998,64 L828,198" className="wpf-solar" markerEnd="url(#wpf-as)" />
        </g>
      )}
      {werte?.solarW != null && (
        <>
          <text x="980" y={150 + dy + flach} className="wpf-sm" fill="#9a7b00">
            Solare Gewinne {watttext(werte.solarW)}
          </text>
          <text x="980" y={166 + dy + flach} className="wpf-xs" fill="#b9a24a">
            Fenster · geschätzt
          </text>
        </>
      )}
    </>
  );
}

// Übergabe an die Räume: Fußbodenheizung, Heizkörper oder Lüfter.
function uebergabe(schema: Schemabild) {
  const { bau, heizkoerperzahl, feldX, feldbreite, bodenOben, hausAktiv, farben, liegt, kreisName, werte, kesselbau } =
    schema;
  return (
    <>
      {["heizkoerper", "konvektor"].includes(bau.uebergabe ?? "") ? (
        <g>
          {Array.from({ length: heizkoerperzahl }, (_, i) => (
            <g key={i} transform={`translate(${feldX + 4 + i * (feldbreite / heizkoerperzahl)} ${bodenOben - 16})`}>
              <path
                d={`M-4,16 H${feldbreite / heizkoerperzahl - 4}`}
                className="wpf-pipe"
                stroke={hausAktiv ? farben.vl : INAKTIV}
                style={{ strokeWidth: 5 }}
              />
              <rect width={feldbreite / heizkoerperzahl - 12} height="30" rx="4" className="wpf-floor" />
              {Array.from({ length: Math.floor((feldbreite / heizkoerperzahl - 14) / 9) }, (_, k) => 8 + k * 9).map(
                (x) => (
                  <line key={x} x1={x} y1="4" x2={x} y2="26" className="wpf-floor-fin" />
                ),
              )}
            </g>
          ))}
        </g>
      ) : (
        <>
          <rect x={feldX} y={bodenOben - 10} width={feldbreite} height="22" rx="5" className="wpf-floor" />
          {Array.from({ length: Math.floor((feldbreite - 20) / 18) }, (_, i) => feldX + 16 + i * 18).map((x) => (
            <line key={x} x1={x} y1={bodenOben - 6} x2={x} y2={bodenOben + 8} className="wpf-floor-fin" />
          ))}
        </>
      )}
      <text x={feldX + feldbreite / 2} y={liegt ? bodenOben - 21 : bodenOben + 30} className="wpf-sm">
        {kreisName}
        {werte?.heizThermW != null || !kesselbau ? ` · ${watttext(werte?.heizThermW)}` : ""}
      </text>
    </>
  );
}

// Rücklauf zum Erzeuger, mit liegendem Puffer.
function ruecklauf(schema: Schemabild) {
  const {
    feldX,
    feldbreite,
    tank,
    bau,
    bodenOben,
    raumUnten,
    werte,
    hausAktiv,
    farben,
    rohrR,
    mitWp,
    wendelEnde,
    wwAktiv,
    leitung,
    masse,
    imHaus,
    engR,
    fluss,
    liegt,
    puf,
  } = schema;

  const feldEnde = feldX + feldbreite;
  const kachelX = tank ? 948 : feldEnde + 24;
  const stuetzt = bau.solar && !!bau.solarHeizt && tank;
  // Solarthermie mit Heizungsunterstützung: Der Rücklauf läuft unten durch den Kombispeicher und kommt wärmer
  // wieder heraus.
  const durch = [`M${feldEnde},${bodenOben} H1033 V462 H1088`, `M1094,434 H1048 V${raumUnten}`];
  const hebt = (werte?.wwUntenC ?? -99) > (werte?.ruecklauf ?? 99) + 1;
  return (
    <>
      {!stuetzt && (
        <path
          d={`M${feldEnde},${bodenOben} H${kachelX} V${raumUnten}`}
          className="wpf-pipe"
          stroke={hausAktiv ? farben.rl : INAKTIV}
          style={{ strokeWidth: hausAktiv ? rohrR : 6 }}
        />
      )}
      {mitWp && (
        <path
          d={`M1100,${wendelEnde} H1018 V${raumUnten} H948`}
          className="wpf-pipe"
          stroke={wwAktiv ? KALT : INAKTIV}
          style={{ strokeWidth: wwAktiv ? rohrR : 6 }}
        />
      )}
      {stuetzt && (
        <>
          {leitung(durch[0], hausAktiv, farben.rl, farben.rlOv, 7)}
          {leitung(durch[1], hausAktiv, hebt ? WARM : farben.rl, hebt ? "#ffd9b0" : farben.rlOv, 7)}
        </>
      )}
      <path
        d={`M${stuetzt ? 1048 : kachelX},${raumUnten} H${masse.rueck} V372`}
        className="wpf-pipe"
        stroke={imHaus ? farben.rl : INAKTIV}
        style={{ strokeWidth: rohrR }}
      />
      {hausAktiv && (
        <path
          d={
            stuetzt
              ? `M1048,${raumUnten} H${masse.rueck} V372`
              : `M${feldEnde},${bodenOben} H${kachelX} V${raumUnten} H${masse.rueck} V372`
          }
          className="wpf-flow"
          stroke={farben.rlOv}
          style={{ strokeWidth: engR, ...fluss }}
        />
      )}
      {wwAktiv && mitWp && (
        <path
          d={`M1100,${wendelEnde} H1018 V${raumUnten} H${masse.rueck} V372`}
          className="wpf-flow"
          stroke="#bcd6f2"
          style={{ strokeWidth: engR, ...fluss }}
        />
      )}
      {liegt && (
        <>
          <rect x="718" y={raumUnten - 19} width="106" height="38" rx="13" className="wpf-tank" />
          <text x="771" y={raumUnten + 5} className="wpf-xs2">
            Puffer{puf!.liter ? ` ${puf!.liter} l` : ""}
          </text>
        </>
      )}
    </>
  );
}

// Heizkreis mit Puffer, Mischer und Übergabe an die Räume.
export function heizkreis(schema: Schemabild) {
  const {
    leitung,
    mitWp,
    bodenOben,
    feldX,
    hausAktiv,
    farben,
    fliesst,
    wwModus,
    masse,
    kuehlen,
    steht,
    trennt,
    raumUnten,
    puf,
  } = schema;
  return (
    <>
      {leitung(`M702,${mitWp ? 247 : 232} V${bodenOben} H${feldX}`, hausAktiv, farben.vl, farben.vlOv)}
      {mitWp && (
        <>
          <circle cx="702" cy="232" r="15" className={`wpf-valve ${fliesst ? "an" : ""}`} />
          <path d={wwModus ? "M687,232 H719" : "M687,232 H702 V249"} className="wpf-valve-core" />
          <text x="702" y={masse.v === "hydro" ? 196 : 210} className="wpf-xs2">
            3-Wege-Ventil
          </text>
          <text
            x={masse.v === "hydro" ? 690 : 724}
            y="268"
            className={`wpf-sm ${masse.v === "hydro" ? "wpf-r" : "wpf-l"}`}
            fill={wwModus ? KALT : WARM}
          >
            {wwModus ? "→ Warmwasser" : kuehlen ? "→ Kühlen" : "→ Heizen"}
          </text>
        </>
      )}
      {steht && (
        <g>
          <rect
            x="684"
            y={trennt ? 340 : 350}
            width="36"
            height={trennt ? raumUnten - 352 : 84}
            rx="9"
            className="wpf-tank"
          />
          <text
            transform={`translate(706 ${trennt ? (340 + raumUnten - 12) / 2 : 392}) rotate(-90)`}
            className="wpf-xs2"
          >
            Puffer{puf!.liter ? ` ${puf!.liter} l` : ""}
          </text>
          {trennt && (
            <path
              d={`M702,${raumUnten - 12} V${raumUnten}`}
              className="wpf-pipe"
              stroke={fliesst ? farben.rl : INAKTIV}
              style={{ strokeWidth: 6 }}
            />
          )}
          {trennt && (
            <path
              d={`M720,${bodenOben} H${feldX}`}
              className="wpf-pipe"
              stroke={hausAktiv ? farben.vl : INAKTIV}
              style={{ strokeWidth: 7 }}
            />
          )}
        </g>
      )}
      {uebergabe(schema)}

      {ruecklauf(schema)}
    </>
  );
}

// Warmwasserspeicher mit Schichtung, Wärmetauschern und Heizstab.
export function warmwasserspeicher(schema: Schemabild) {
  const {
    tank,
    bau,
    ww,
    dreht,
    mitWp,
    wendelAnfang,
    wwAktiv,
    fluss,
    wpT,
    wendel,
    wendelEnde,
    kesselbau,
    NAME_T,
    ortstext,
    wer,
    solT,
    solarAnfang,
    solarEnde,
    solarAktiv,
    kesT,
    kesselAn,
    stabY,
    zustand,
    werte,
  } = schema;
  return (
    tank && (
      <>
        <text x="1136" y="240" className="wpf-sm">
          {bau.wwwp ? "WW-Wärmepumpe" : bau.tankArt === "kombi" ? "Kombispeicher" : "WW-Speicher"}
          {ww?.liter ? ` ${ww.liter} l` : ""}
        </text>
        {bau.wwwp && (
          <>
            <circle cx="1106" cy="260" r="10" className="wpf-fanring" style={{ fill: "#fff" }} />
            <g style={bau.wwwp.an ? dreht(1.1) : undefined}>
              {[0, 90, 180, 270].map((x) => (
                <ellipse
                  key={x}
                  cx="1106"
                  cy="260"
                  rx="2.6"
                  ry="8"
                  transform={`rotate(${x} 1106 260)`}
                  className="wpf-blade"
                />
              ))}
            </g>
            <text x="1120" y="264" className="wpf-xs wpf-l" fill={bau.wwwp.an ? STROM : undefined}>
              {bau.wwwp.an == null ? "–" : !bau.wwwp.an ? "aus" : bau.wwwp.w != null ? watttext(bau.wwwp.w) : "an"}
            </text>
          </>
        )}
        {mitWp && (
          <>
            <path
              d={`M717,232 H1070 V${wendelAnfang} H1100`}
              className="wpf-pipe"
              stroke={wwAktiv ? WARM : INAKTIV}
              style={{ strokeWidth: 7 }}
            />
            {wwAktiv && (
              <path
                d={`M717,232 H1070 V${wendelAnfang} H1100`}
                className="wpf-flow"
                stroke="#ffd9b0"
                style={{ strokeWidth: 3.5, ...fluss }}
                markerEnd="url(#wpf-aw)"
              />
            )}
            {wpT!.typ === "wendel" ? (
              <path
                d={wendel(wendelAnfang, wendelEnde, false)}
                className="wpf-wt"
                style={{ stroke: wwAktiv ? WARM : "#c6903f" }}
              />
            ) : (
              <path
                d={`M1100,${wendelAnfang} h14 m-14,${wendelEnde - wendelAnfang} h14`}
                className="wpf-wt"
                style={{ stroke: wwAktiv ? WARM : "#c6903f", strokeWidth: 5 }}
              />
            )}
            {!(bau.wwwp && wpT!.lage === "oben") && (
              <text
                x="1140"
                y={wpT!.lage === "ganz" ? wendelEnde + 14 : wendelAnfang - 10}
                className="wpf-xs2 wpf-tag-wp"
                style={kesselbau ? { fontSize: 11.5 } : undefined}
              >
                {NAME_T[wpT!.typ]}
                {ortstext(wpT!)} · {wer}
              </text>
            )}
          </>
        )}
        {solT && (
          <>
            <path
              d={wendel(solarAnfang, solarEnde, true)}
              className="wpf-wt"
              style={{ stroke: solarAktiv ? "#d9542e" : "#c6903f" }}
            />
            <text x="1136" y={solarEnde + 13} style={{ fontSize: 11.5 }} className="wpf-xs2 wpf-tag-sol">
              WT{ortstext(solT)} · Solar
            </text>
          </>
        )}
        {kesT && kesT !== solT && (
          <>
            <path
              d={wendel(...WENDEL[kesT.lage], false)}
              className="wpf-wt"
              style={{ stroke: kesselAn ? WARM : "#c6903f" }}
            />
            <text x="1136" y={WENDEL[kesT.lage][1] + 14} className="wpf-xs2">
              WT{ortstext(kesT)} · {kesselbau ? "2. Gerät" : "Kessel"}
            </text>
          </>
        )}
        {bau.heizstab && (
          <>
            <rect
              x="1181"
              y={stabY - 7}
              width="8"
              height="14"
              rx="1"
              className={`wpf-heizstab-fl ${zustand.stabAktiv ? "an" : ""}`}
            />
            <path
              d={`M1181,${stabY} H${stabY < 300 ? 1160 : 1136}`}
              className={`wpf-heizstab ${zustand.stabAktiv ? "an" : ""}`}
            />
            {stabY < 300 ? (
              <text x="1192" y={stabY + 4} className="wpf-xs wpf-l" style={{ fontSize: 11.5 }}>
                Heizstab
              </text>
            ) : (
              <text x="1150" y={stabY - 9} className="wpf-xs">
                Heizstab
              </text>
            )}
            {zustand.stabAktiv && (
              <text
                x={stabY < 300 ? 1192 : 1150}
                y={stabY + (stabY < 300 ? 19 : 15)}
                className={`wpf-xs ${stabY < 300 ? "wpf-l" : ""}`}
                fill={STROM}
              >
                {watttext(werte?.heizstabW)}
              </text>
            )}
          </>
        )}
        {(
          [
            ["wwObenC", 305],
            ["wwUntenC", 412],
          ] as const
        ).map(
          ([k, y]) =>
            werte?.[k] != null && (
              <g key={k}>
                <circle cx="1092" cy={y} r="4" className="wpf-fuehler" />
                <text x="1078" y={y + 4} className="wpf-xs wpf-r">
                  {mitNachkomma(werte[k])} °C
                </text>
              </g>
            ),
        )}
        {werte?.wwObenC == null && werte?.wwIst != null && (
          <>
            <circle cx="1092" cy="305" r="4" className="wpf-fuehler" />
            <text x="1078" y="309" className="wpf-xs wpf-r">
              {mitNachkomma(werte.wwIst)} °C
            </text>
          </>
        )}
        {werte?.wwSpeicherKwh != null && (
          <>
            <text x="1136" y="490" className="wpf-xs2">
              Therm. Speicher
            </text>
            <rect x="1091" y="498" width="90" height="22" rx="6" className="wpf-store" />
            <rect
              x="1094"
              y="501"
              width={Math.max(0, Math.min(84, (werte.wwSpeicherKwh / (ww?.vollKwh ?? 12)) * 84))}
              height="16"
              rx="4"
              className="wpf-store-fill"
            />
            <text x="1136" y="513" className="wpf-store-val">
              {mitNachkomma(werte.wwSpeicherKwh, 1)} kWh
            </text>
          </>
        )}
      </>
    )
  );
}

// Kombitherme: Warmwasser ohne Speicher.
export function kombitherme(schema: Schemabild) {
  const { kombi, leitung, oberhalb, wwAktiv, fluss, werte } = schema;
  return (
    kombi && (
      <>
        {leitung(oberhalb ? "M626,255 H1150 V262" : "M626,176 H1150 V262", wwAktiv, WARM, "#ffd9b0", 7, 3.5, undefined)}
        <text x="1138" y={oberhalb ? 246 : 166} className="wpf-lbl wpf-r">
          Warmwasser direkt aus dem Gerät
        </text>
        <path
          d="M1132,262 h36 v14 h-10 v-4 h-16 v4 h-10 Z M1142,276 h16 v10 h-16 Z"
          fill="#c3cdda"
          stroke="#8aa0bb"
          strokeWidth="1.6"
        />
        <path d="M1110,322 h80 q-4,34 -30,34 h-20 q-26,0 -30,-34 Z" fill="#fff" stroke="#8aa0bb" strokeWidth="2" />
        {wwAktiv && <path d="M1150,288 V340" className="wpf-flow" stroke={WARM} style={{ strokeWidth: 5, ...fluss }} />}
        <text x="1150" y="376" className="wpf-sm">
          {wwAktiv ? "wird gezapft" : werte?.wwIst != null ? `${mitNachkomma(werte.wwIst)} °C` : "bereit"}
        </text>
      </>
    )
  );
}

// Solarthermie: Kollektor auf dem Dach und die Leitung zum Speicher.
export function solarthermie(schema: Schemabild) {
  const { bau, tank, dach, solarAktiv, leitung, masse, solarAnfang, langsam, solarEnde, pumpe, dreht, werte } = schema;
  return (
    bau.solar &&
    tank &&
    (() => {
      const dachLinks = dach(1092);
      const dachRechts = dach(1172);
      const aktiv = solarAktiv;
      return (
        <>
          <path
            d={`M1096,${dachLinks - 10} L1176,${dachRechts - 10} L1172,${dachRechts} L1092,${dachLinks} Z`}
            className={`wpf-kollektor ${aktiv ? "an" : ""}`}
          />
          {[0.14, 0.31, 0.48, 0.65, 0.82].map((t) => (
            <line
              key={t}
              x1={1096 + 80 * t}
              y1={dachLinks - 10 + (dachRechts - dachLinks) * t}
              x2={1092 + 80 * t}
              y2={dachLinks + (dachRechts - dachLinks) * t}
              className="wpf-koll-line"
            />
          ))}
          <text x="1150" y={dach(1132) - 38} className="wpf-sm" fill="#b06a3a">
            Solarthermie
          </text>
          {leitung(
            `M1168,${dachRechts} V${masse.traufe - 6} H1206 V${solarAnfang} H1178`,
            aktiv,
            WARM,
            "#ffd0b0",
            6,
            3,
            "url(#wpf-aw)",
            langsam,
          )}
          {leitung(
            `M1178,${solarEnde} H1226 V${dach(1226) - 24} H1176`,
            aktiv,
            KALT,
            "#bcd6f2",
            6,
            3,
            undefined,
            langsam,
          )}
          {pumpe(1226, 360, 12, aktiv, dreht(1.1))}
          <text x="1244" y="352" className="wpf-xs wpf-l">
            Pumpe
          </text>
          <text x="1244" y="366" className="wpf-xs wpf-l" fill={aktiv ? STROM : undefined}>
            {aktiv ? watttext(werte?.solarThermPumpeW) : "aus"}
          </text>
        </>
      );
    })()
  );
}

// Zweiter Wärmeerzeuger unter dem Haus.
export function zweiterErzeuger(schema: Schemabild) {
  const { kessel, leitung, tank, versatz, bodenOben, kesselAn, kesT } = schema;
  return (
    kessel && (
      <g>
        {kessel.heizung &&
          leitung(
            `M${tank ? 908 : 880},${590 + versatz} V${bodenOben + 12}`,
            kesselAn,
            WARM,
            "#ffd9b0",
            7,
            3.5,
            undefined,
            {
              animation: "wpf-flow 1.6s linear infinite",
            },
          )}
        {kessel.warmwasser &&
          tank &&
          leitung(
            `M940,${624 + versatz} ${kesT ? `H1064 V${WENDEL[kesT.lage][1]} H1100` : "H1064 V460 H1090"}`,
            kesselAn,
            WARM,
            "#ffd9b0",
            7,
            3.5,
            undefined,
            { animation: "wpf-flow 1.6s linear infinite" },
          )}
        <g transform={`translate(0 ${versatz})`}>
          <rect x="740" y="590" width="200" height="70" rx="10" className={`wpf-tank ${kesselAn ? "an" : ""}`} />
          {kessel.wp ? (
            <>
              <circle cx="770" cy="625" r="18" className="wpf-fanring" />
              {[0, 72, 144, 216, 288].map((x) => (
                <ellipse
                  key={x}
                  cx="770"
                  cy="625"
                  rx="4.5"
                  ry="14"
                  transform={`rotate(${x} 770 625)`}
                  className="wpf-blade"
                />
              ))}
            </>
          ) : (
            <path
              d="M768,646 c-12,-8 -8,-22 2,-32 c2,8 8,8 8,14 c4,-4 4,-8 3,-12 c10,10 8,24 -2,30 Z"
              fill={kesselAn ? "#e8732c" : "#c3cdda"}
            />
          )}
          <text x="796" y="620" className="wpf-lbl wpf-l">
            {kessel.label.length > 18 ? `${kessel.label.slice(0, 17)}…` : kessel.label}
          </text>
          <text x="796" y="643" className="wpf-val wpf-l">
            {kessel.kw == null ? "–" : kesselAn ? `${zahlText(kessel.kw, 1)} kW` : "aus"}
          </text>
        </g>
      </g>
    )
  );
}

// Räume mit Temperatur und Heizleistung.
export function raumkaesten(schema: Schemabild) {
  const { raeume, raumLinks, werte, raumRechts, raster, bau, warmAn, umkehr, ventil, mitte, bodenOben, liegt } = schema;
  return raeume.length ? (
    <>
      <text x={raumLinks + 2} y="294" className="wpf-xs2 wpf-l">
        Räume im Mittel
      </text>
      <text x={raumLinks + 2} y="320" className="wpf-mittel">
        {mitNachkomma(werte?.raum)} °C
      </text>
      {werte?.speicherKwh != null && <Gebaeude x={raumRechts - 146} y={287} kwh={werte.speicherKwh} />}
      {raumAuswahl(raeume, raster.gezeigt).drin.map((raum, i) => {
        const kastenX = raumLinks + (i % raster.spalten) * (raster.breite + 5);
        const kastenY = 332 + Math.floor(i / raster.spalten) * 47;
        const regel = bau.raumregelung !== "keine" || raum.ventil != null;
        const offen = (raum.ventil ?? 0) > 0;
        const voll = raster.breite;
        const platz = Math.floor((voll - 8) / 6);
        const warm = warmAn && (raum.ventil == null || offen);
        const vx1 = kastenX + voll - (raum.ventil == null ? 11 : raum.ventil >= 99.5 ? 43 : 38);
        const ventilY = kastenY + 29;
        return (
          <g key={raum.id}>
            <title>
              {[
                raum.name,
                raum.ist != null ? `${mitNachkomma(raum.ist)} °C` : "",
                raum.soll != null ? `Soll ${mitNachkomma(raum.soll)} °C` : "",
                raum.ventil != null ? `Ventil ${mitNachkomma(raum.ventil, 0)} %` : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </title>
            <rect
              x={kastenX}
              y={kastenY}
              width={voll}
              height="42"
              rx="6"
              className={`wpf-zimmer ${warm ? (umkehr ? "kalt" : "warm") : ""}`}
            />
            <text x={kastenX + 6} y={kastenY + 14} className="wpf-zname">
              {raum.name.length > platz ? `${raum.name.slice(0, platz - 1)}…` : raum.name}
            </text>
            <text x={kastenX + 6} y={kastenY + 33} className="wpf-zwert">
              {mitNachkomma(raum.ist)}°
            </text>
            {regel ? (
              <>
                <path d={ventil(vx1, ventilY, 0.5)} className={`wpf-stell ${offen ? "auf" : ""}`} />
                <path d={`M${vx1},${ventilY} v-7 m-4,0 h8`} className="wpf-stell-kopf" />
                {raum.ventil != null && (
                  <text x={kastenX + voll - 4} y={kastenY + 33} className="wpf-zklein wpf-r">
                    {mitNachkomma(raum.ventil, 0)} %
                  </text>
                )}
              </>
            ) : (
              raum.soll != null && (
                <text x={kastenX + voll - 4} y={kastenY + 33} className="wpf-zklein wpf-r">
                  Soll {mitNachkomma(raum.soll, raum.soll % 1 ? 1 : 0)}
                </text>
              )
            )}
          </g>
        );
      })}
      {raeume.length > raster.gezeigt && (
        <text x={mitte} y={bodenOben - (liegt ? 36 : 20)} className="wpf-xs">
          und {raeume.length - raster.gezeigt} weitere
        </text>
      )}
    </>
  ) : werte?.raum == null ? null : (
    <>
      <text x={mitte} y="300" className="wpf-room-lbl">
        {werte.raumAus === "raeume" ? "Mittel der Räume" : "Raum (Mittel der Sensoren)"}
      </text>
      <text x={mitte} y="338" className="wpf-room">
        {mitNachkomma(werte.raum)} °C
      </text>
      {werte.raumAnzahl ? (
        <text x={mitte} y="356" className="wpf-xs">
          Mittel aus {werte.raumAnzahl}{" "}
          {werte.raumAus === "raeume"
            ? werte.raumAnzahl === 1
              ? "Raum"
              : "Räumen"
            : werte.raumAnzahl === 1
              ? "Sensor"
              : "Sensoren"}
        </text>
      ) : null}
      {werte.speicherKwh != null && <Gebaeude x={mitte - 75} y={377} kwh={werte.speicherKwh} />}
    </>
  );
}

// Wärmeverluste über das Dach.
export function waermeverluste(schema: Schemabild) {
  const { werte, ventilX, dy, holzkamin, steil } = schema;
  return (
    werte?.verlustW != null && (
      <g transform={`translate(${ventilX - 748} ${dy - (holzkamin ? 110 * steil : 0)})`}>
        <path d="M748,140 L720,100" className="wpf-verlust" markerEnd="url(#wpf-av)" />
        <text x="676" y="100" className="wpf-sm" fill={VERL}>
          Verluste
        </text>
        <text x="676" y="116" className="wpf-val" fill={VERL}>
          {watttext(werte.verlustW)}
        </text>
        {werte.uaWperK != null && (
          <text x="676" y="131" className="wpf-xs">
            UA {werte.uaWperK} W/K
          </text>
        )}
      </g>
    )
  );
}

// Boden und Hülle des Hauses.
export function bodenUndHuelle(schema: Schemabild) {
  const { grund, BODEN, kessel, rand, unten, masse, first, hausRechts } = schema;
  return (
    <>
      {grund && (
        <>
          <rect x={0} y={BODEN} width={kessel ? 700 : rand} height={unten - BODEN} className="wpf-erde" />
          <path d={`M0,${BODEN} H${kessel ? 700 : rand}`} className="wpf-boden" />
        </>
      )}
      <path
        d={`M${masse.wand},${masse.traufe} L${first},${masse.traufe - 120} L${hausRechts},${masse.traufe}`}
        className="wpf-roof"
      />
      <rect
        x={masse.wand}
        y={masse.traufe}
        width={hausRechts - masse.wand}
        height={BODEN - masse.traufe}
        rx="10"
        className="wpf-house"
      />
      <text x={masse.v === "mono" ? 912 : 880} y={masse.traufe + 30} className="wpf-cap">
        Haus
      </text>

      {geraetehuellen(schema)}
    </>
  );
}

// Wärme, die in Wänden, Estrich und Einrichtung steckt
const Gebaeude = ({ x, y, kwh }: { x: number; y: number; kwh: number }) => (
  <g>
    <text x={x + 73} y={y + 7} className="wpf-xs2">
      Therm. Speicher
    </text>
    <rect x={x} y={y + 13} width="146" height="26" rx="7" className="wpf-store" />
    <rect
      x={x + 3}
      y={y + 16}
      width={Math.max(0, Math.min(140, (kwh / 150) * 140))}
      height="20"
      rx="5"
      className="wpf-store-fill"
    />
    <text x={x + 73} y={y + 30} className="wpf-store-val">
      {mitNachkomma(kwh, 0)} kWh · geschätzt
    </text>
  </g>
);
