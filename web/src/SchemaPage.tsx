// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Die ganze Wärme- oder Stromseite des Hauses mit aktuellen Werten, gezeichnet aus dem Anlagenmodell.
// Zu jedem Gerät die Seiten, die es dafür gibt. Angeboten wird nur, was auch im Menü stehen könnte.

import { useEffect, useMemo, useState } from "react";
import { ARTEN, ERZEUGER, teil, type Anlage, type Art } from "./anlage/modell";
import type { Live } from "./anlage/fluss";
import { stromBild, waermeBild } from "./anlage/schema";
import { Zeichnung } from "./AnlagenSchema";
import { SEITEN } from "./ausstattung";
import { useAusstattung } from "./haus";
import { darf, darfSeite } from "./rechte";
import { RaumKacheln } from "./RaumKacheln";
import { merkeGeraet } from "./ui/geraetewahl";
import { merkeHeizung } from "./WpEnergieflussPage";
import { Hinweisbox, Karte, Seite } from "./ui/Bausteine";

const LIVE: Ziel = ["wp-energiefluss", "Liveansicht"];
const WW: Ziel = ["warmwasser", "Warmwasser"];
const BILANZ: Ziel = ["waermebilanz", "Wärmebilanz"];

const AUTO: Ziel[] = [
  ["elektroauto", "Elektroauto"],
  ["ladeplaner", "Ladeplaner"],
];

type Ziel = [string, string];

const ZIEL: Partial<Record<Art, Ziel[]>> = {
  waermepumpe: [
    LIVE,
    ["wp-monitoring", "Auswertung"],
    ["wp-messwertverlauf", "Tagesverlauf"],
    ["wp-steuerung", "Steuerung"],
    ["wp-fahrplan", "Fahrplan"],
    BILANZ,
  ],
  kessel: [LIVE, BILANZ, ["brennstofftarif", "Brennstofftarif & Zähler"]],
  fernwaerme: [LIVE, BILANZ, ["brennstofftarif", "Brennstofftarif & Zähler"]],
  bhkw: [LIVE, BILANZ],
  ofen: [LIVE, BILANZ],
  direktheizung: [LIVE, BILANZ],
  anderes: [BILANZ],
  speicher: [WW],
  heizstab: [WW, BILANZ],
  solarthermie: [WW, BILANZ],
  wwwp: [WW, BILANZ],
  durchlauferhitzer: [LIVE, WW, BILANZ],
  zapfstellen: [WW],
  wasser: [
    ["wasserverbrauch", "Wasserverbrauch"],
    ["wassertarif", "Wassertarif & Zähler"],
  ],
  netz: [
    ["stromverbrauch", "Stromverbrauch"],
    ["rueckblick", "Rückblick"],
    ["energiekosten", "Stromtarif & Zähler"],
  ],
  pv: [["stromerzeugung", "Stromerzeugung"]],
  batterie: [["marstek", "Speicher"]],
  wallbox: AUTO,
  fahrzeug: AUTO,
  smgw: [["smgw", "Smart Meter Gateway"]],
  steuerbox: [["eebus", "Netzsteuerung"]],
  verbraucher: [["verbraucher", "Verbraucher"]],
  zaehler: [["verbraucher", "Verbraucher"]],
  klima: [LIVE, ["verbraucher", "Verbraucher"]],
  lueftung: [["verbraucher", "Verbraucher"]],
};

const TITEL = { waerme: "Wärmeschema", strom: "Stromschema" };

export function SchemaPage({ art, navigate }: { art: "waerme" | "strom"; navigate: (r: string) => void }) {
  const [d, setD] = useState<(Live & { anlage: Anlage | null }) | null>(null);
  const [fehler, setFehler] = useState(false);
  const [wahl, setWahl] = useState<string | null>(null);
  const haus = useAusstattung();
  useEffect(() => {
    let ab = false;
    const lade = () =>
      fetch("api/anlage/live")
        .then((r) => {
          if (!r.ok) throw 0;
          return r.json();
        })
        .then((j) => {
          if (!ab) {
            setD(j);
            setFehler(false);
          }
        })
        .catch(() => {
          if (!ab) setFehler(true);
        });

    void lade();
    const t = setInterval(lade, 5000);
    return () => {
      ab = true;
      clearInterval(t);
    };
  }, []);

  const a = d?.anlage ?? null;
  const plan = a && JSON.stringify(a);
  const b = useMemo(() => (plan ? (art === "waerme" ? waermeBild : stromBild)(JSON.parse(plan)) : null), [plan, art]);
  const raeume = a && !fehler ? a.teile.filter((x) => x.art === "raum" && d?.teile[x.id]) : [];
  const t = a && wahl ? teil(a, wahl) : undefined;
  const l = t && d?.teile[t.id];
  // Die Liveansicht gibt es nur für Geräte, deren Inneres FLUX zeichnen kann.
  const ziele =
    !t || t.status !== "betrieb"
      ? []
      : (ZIEL[t.art] ?? []).filter(
          ([r]) =>
            darfSeite(r) &&
            (!SEITEN[r] || SEITEN[r].da(haus)) &&
            (r !== LIVE[0] ||
              (t.art === "waermepumpe"
                ? haus.wpBild
                : ["kessel", "fernwaerme", "bhkw"].includes(t.art)
                  ? haus.kesselbild
                  : haus.wpBild || haus.kesselbild || haus.ohneZentrale)),
        );

  // Bei mehreren Geräten derselben Art öffnet die Seite gleich das richtige.
  const oeffne = (r: string) => {
    const q = t?.quellen?.[0];
    if (q && t!.art === "waermepumpe") merkeGeraet("waermepumpe", q);
    if (q && t!.art === "speicher") merkeGeraet("speicher", q);
    if (r === LIVE[0] && ["waermepumpe", "kessel", "fernwaerme", "bhkw"].includes(t!.art)) {
      merkeHeizung(t!.art === "waermepumpe" ? "wp" : "gas");
    }
    navigate(r);
  };

  return (
    <Seite
      titel={TITEL[art]}
      info={
        <>
          <p>
            Das Schema entsteht aus deiner Anlage. Bewegung zeigt, wo gerade etwas fließt. Blasse Leitungen ruhen, oder
            FLUX weiß es nicht, weil dort niemand misst.
          </p>
          <p>„≈“ steht vor geschätzten Werten. Tippe auf ein Gerät für Einzelheiten und die Seiten dazu.</p>
        </>
      }
      aktionen={
        darf("verwalten") ? (
          <a className="ui-btn" href="#/anlage">
            Anlage bearbeiten
          </a>
        ) : undefined
      }
    >
      {fehler && <Hinweisbox art="fehler">Die Werte konnten nicht geladen werden.</Hinweisbox>}
      {!d ? (
        !fehler && (
          <Karte>
            <div className="ui-leer">Wird geladen …</div>
          </Karte>
        )
      ) : !a || !b ? (
        <Karte>
          <div className="ui-leer">
            {darf("verwalten") ? (
              <>
                Das Schema erscheint, sobald deine Anlage bestätigt ist. <a href="#/anlage">Anlage ansehen</a>
              </>
            ) : (
              "Das Schema erscheint, sobald ein Verwalter die Anlage bestätigt hat."
            )}
          </div>
        </Karte>
      ) : (
        <Karte>
          <Zeichnung
            b={b}
            titel={TITEL[art]}
            live={fehler ? { teile: {}, aussen: null, raum: null } : d}
            a={a}
            art={art}
            gewaehlt={wahl}
            onWahl={(id) => {
              setWahl(id === wahl ? null : id);
              if (id !== wahl) {
                setTimeout(
                  () => document.getElementById("an-wahl")?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
                  60,
                );
              }
            }}
          />
        </Karte>
      )}
      {a && art === "waerme" && raeume.length > 0 && (
        <Karte titel="Räume" zusatz={`${raeume.length}`}>
          <RaumKacheln
            raeume={raeume.map((r) => ({
              id: r.id,
              name: r.name,
              ist: null,
              soll: null,
              ventil: null,
              ...d!.teile[r.id].raum,
            }))}
            fliesst={
              raeume.some((r) => d!.teile[r.id].raum?.ventil) ||
              a.teile.some((x) => ERZEUGER.includes(x.art) && d!.teile[x.id]?.an === true)
            }
          />
        </Karte>
      )}
      {t && (
        <div id="an-wahl">
          <Karte titel={t.name} zusatz={t.name === ARTEN[t.art].l ? undefined : ARTEN[t.art].l}>
            <p>
              {l?.wert
                ? `${l.schaetzung ? "geschätzt " : ""}${l.wert}`
                : t.status === "geplant"
                  ? "Dieses Gerät ist erst geplant."
                  : "Für dieses Gerät gibt es keine Messwerte."}
              {l?.neben?.length ? `, ${l.neben.join(", ")}` : ""}
            </p>
            {ziele.length > 0 && (
              <div className="ui-reihe ui-abstand">
                {ziele.map(([r, l2], i) => (
                  <button key={r} type="button" className={`ui-btn${i ? "" : " haupt"}`} onClick={() => oeffne(r)}>
                    {l2}
                  </button>
                ))}
              </div>
            )}
          </Karte>
        </div>
      )}
    </Seite>
  );
}
