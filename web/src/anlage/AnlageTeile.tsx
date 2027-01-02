// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Eingaben zum Anlagenmodell: Ankreuzen, Bilder für den Speicher und das Formular eines Bausteins.

import { useState, type ReactNode } from "react";
import {
  ANSCHLUSS,
  ARTEN,
  HOEHEN,
  KACHELN,
  RAEUME,
  SPEICHERBILDER,
  aendere,
  aktiv,
  anschlussName,
  anschlussPasst,
  brauchtAnschluss,
  felder,
  freieAnschluesse,
  gehoertZu,
  neueId,
  ohne,
  plus,
  setzeBild,
  teil,
  type Anlage,
  type Anschluss,
  type Bereich,
  type Feld as FEHLT,
  type Kachel,
  type SpeicherBild,
  type Status,
  type Teil,
  type Wert,
} from "../../../server/src/gemeinsam/anlage/modell";
import { PvStraenge } from "./AnlagePv";
import { HeizstabHoehe, SpeicherGeometrie, stabLage } from "./AnlageSpeicher";
import { Umschalter } from "../ui/Bausteine";
import { DatumFeld, Formular, Haken, TextFeld, WahlFeld, ZahlFeld } from "../ui/Formular";

// Ein Teil des Formulars zum Aufklappen. Zugeklappt sagt die Zeile, was schon eingetragen ist.
export const Abschnitt = ({ titel, zusatz, children }: { titel: string; zusatz?: ReactNode; children: ReactNode }) => (
  <details className="qu-mehr an-abschnitt">
    <summary>
      <span>{titel}</span>
      {zusatz && <span className="ui-neben">{zusatz}</span>}
    </summary>
    {children}
  </details>
);

export type Setze = (f: (a: Anlage) => Anlage) => void;

// „Weiß ich nicht“ ist eine Antwort, leer heißt noch nicht beantwortet.
export function Angabe({
  feld,
  wert,
  onChange,
}: {
  feld: FEHLT;
  wert: Wert | undefined;
  onChange: (v: Wert | undefined) => void;
}) {
  if (feld.typ === "zahl") {
    return (
      <ZahlFeld
        label={feld.l}
        einheit={feld.einheit || undefined}
        min={feld.min ?? 0}
        hinweis={feld.hinweis ?? (feld.wichtig ? "leer lassen, wenn unbekannt" : undefined)}
        wert={typeof wert === "number" ? wert : ""}
        onChange={(v) => onChange(v === "" ? undefined : v)}
      />
    );
  }

  const opt: Array<[string, string]> =
    feld.typ === "ja"
      ? [
          ["ja", "ja"],
          ["nein", "nein"],
        ]
      : feld.optionen!;

  const auswahlwert = wert == null ? "" : wert === true ? "ja" : wert === false ? "nein" : String(wert);
  return (
    <WahlFeld
      label={feld.l}
      hinweis={feld.hinweis}
      wert={auswahlwert}
      optionen={[["", "bitte wählen"], ...opt, ["?", "weiß ich nicht"]]}
      onChange={(v) => onChange(v === "" ? undefined : v === "?" ? "?" : feld.typ === "ja" ? v === "ja" : v)}
    />
  );
}

// Formular aus einer Liste von Feldern des Anlagenmodells.
export function Angaben({
  liste,
  werte,
  onChange,
}: {
  liste: FEHLT[];
  werte: Record<string, Wert>;
  onChange: (w: Record<string, Wert>) => void;
}) {
  return (
    <Formular>
      {liste.map((feld) => (
        <Angabe
          key={feld.k}
          feld={feld}
          wert={werte[feld.k]}
          onChange={(v) => {
            const { [feld.k]: _alt, ...r } = werte;
            onChange(v === undefined ? r : { ...r, [feld.k]: v });
          }}
        />
      ))}
    </Formular>
  );
}

// --- Was gibt es bei dir? ---
const BEREICHE: Bereich[] = ["Heizen", "Warmwasser", "Kühlen und Lüften", "Strom", "Laden", "Wasser und Umgebung"];

// Kacheln, um vorhandene Geräte anzukreuzen.
export function Ankreuzen({
  anlage,
  setze,
  bereiche = BEREICHE,
}: {
  anlage: Anlage;
  setze: Setze;
  bereiche?: Bereich[];
}) {
  const teile = aktiv(anlage);
  const zahl = (k: Kachel) => teile.filter((t) => gehoertZu(t, k));
  const weg = (kachel: Kachel) => {
    const teil = zahl(kachel).at(-1);
    if (
      teil &&
      ((!Object.keys(teil.werte).some((f) => f !== Object.keys(kachel.werte ?? {})[0]) &&
        !teil.ziele.length &&
        !teil.quellen?.length) ||
        window.confirm(`„${teil.name}“ mit allen Angaben entfernen?`))
    ) {
      setze((x) => ohne(x, teil.id));
    }
  };

  return (
    <>
      {bereiche.map((bereich) => (
        <div key={bereich}>
          <h4 className="ui-zwischentitel">{bereich}</h4>
          <div className="an-kacheln" role="group" aria-label={bereich}>
            {KACHELN.filter((k) => k.bereich === bereich).map((kachel) => {
              const anzahl = zahl(kachel).length;
              return (
                <div key={kachel.v} className={`an-kachel${anzahl ? " an" : ""}`}>
                  <button
                    type="button"
                    aria-pressed={anzahl > 0}
                    onClick={() => (anzahl ? weg(kachel) : setze((x) => plus(x, kachel)))}
                  >
                    {kachel.l}
                  </button>
                  {anzahl > 0 && (
                    <span className="an-anzahl">
                      <button type="button" aria-label={`${kachel.l}: eins weniger`} onClick={() => weg(kachel)}>
                        −
                      </button>
                      <b>{anzahl}</b>
                      <button
                        type="button"
                        aria-label={`${kachel.l}: eins mehr`}
                        onClick={() => setze((x) => plus(x, kachel))}
                      >
                        +
                      </button>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );
}

// --- Speicher ---
function Wendel({ y }: { y: number }) {
  return (
    <path
      d={`M8 ${y}H40q6 0 6 4t-6 4H22q-6 0-6 4t6 4H8`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
    />
  );
}

// Kleines Bild eines Speichers mit seinen Wärmetauschern.
export function SpeicherSymbol({ bild }: { bild: Pick<SpeicherBild, "werte" | "anschluesse"> }) {
  const wendeln = bild.anschluesse.filter((x) => x.typ === "wendel");
  const kombi = bild.werte.inhalt === "kombi";
  return (
    <svg viewBox="0 0 64 84" width={54} height={70} aria-hidden="true">
      <rect x={12} y={4} width={44} height={76} rx={10} fill="none" stroke="currentColor" strokeWidth={2} />
      {kombi && (
        <rect
          x={24}
          y={11}
          width={22}
          height={24}
          rx={6}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeDasharray="3 2"
        />
      )}
      {wendeln.map((x, i) => (
        <Wendel key={i} y={x.hoehe === "oben" ? 16 : 54} />
      ))}
      {bild.anschluesse.some((x) => x.typ === "direkt") && (
        <path
          d={`M2 ${kombi ? 42 : 18}H20m-5-4 5 4-5 4`}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.4}
          strokeLinecap="round"
        />
      )}
      {!bild.anschluesse.length && <path d="M56 58H26" stroke="currentColor" strokeWidth={4} strokeLinecap="round" />}
    </svg>
  );
}

// Welchen Anschluss des Speichers nutzt das Gerät? Steht beim Gerät und beim Speicher.
function AnschlussWahl({
  anlage,
  erzeuger,
  speicher,
  setze,
}: {
  anlage: Anlage;
  erzeuger: Teil;
  speicher: Teil;
  setze: Setze;
}) {
  const ziel = erzeuger.ziele.find((y) => y.zu === speicher.id);
  const frei = freieAnschluesse(anlage, erzeuger, speicher);
  if (!speicher.anschluesse) return <span className="ui-neben">Anschluss folgt beim Speicher</span>;
  if (!ziel || !speicher.anschluesse.length) return null;
  return (
    <select
      className="ui-auswahl"
      aria-label={`Anschluss von ${erzeuger.name} an ${speicher.name}`}
      value={ziel.anschluss ?? ""}
      onChange={(ereignis) => {
        const wahl = ereignis.target.value;
        setze((x) =>
          aendere(x, erzeuger.id, {
            ziele: (teil(x, erzeuger.id)?.ziele ?? []).map((y) => {
              if (y.zu !== speicher.id) return y;
              const { anschluss: _a, ...r } = y;
              return wahl ? { ...r, anschluss: wahl } : r;
            }),
          }),
        );
      }}
    >
      <option value="">Anschluss offen</option>
      {speicher.anschluesse
        .filter((x) => anschlussPasst(erzeuger, speicher, x))
        .map((x) => (
          <option key={x.id} value={x.id} disabled={!frei.includes(x) && ziel.anschluss !== x.id}>
            über {anschlussName(speicher, x.id)}
            {frei.includes(x) || ziel.anschluss === x.id ? "" : " (belegt)"}
          </option>
        ))}
    </select>
  );
}

function SpeicherFormular({ anlage, teil, setze }: { anlage: Anlage; teil: Teil; setze: Setze }) {
  const [bilder, setBilder] = useState(false);
  const anschluesse = teil.anschluesse;
  const lader = aktiv(anlage).filter((x) => x.ziele.some((z) => z.zu === teil.id) && brauchtAnschluss(x, teil));
  const wahl = SPEICHERBILDER.filter(
    (b) => teil.werte.inhalt == null || teil.werte.inhalt === "?" || b.werte.inhalt === teil.werte.inhalt,
  );

  const neu = (neueAnschluesse: Anschluss[]) =>
    setze((bisherige) => {
      const vorhanden = new Set(neueAnschluesse.map((z) => z.id));
      return {
        ...aendere(bisherige, teil.id, { anschluesse: neueAnschluesse }),
        teile: aendere(bisherige, teil.id, { anschluesse: neueAnschluesse }).teile.map((q) => ({
          ...q,
          ziele: q.ziele.map((z) => {
            if (z.zu !== teil.id || !z.anschluss || vorhanden.has(z.anschluss)) return z;
            const { anschluss: _a, ...r } = z;
            return r;
          }),
        })),
      };
    });

  if (!anschluesse || bilder) {
    return (
      <>
        <h4 className="ui-zwischentitel">Welchem Bild gleicht der Speicher?</h4>
        {!wahl.length ? (
          <button type="button" className="ui-btn" onClick={() => neu([])}>
            Anschlüsse einzeln angeben
          </button>
        ) : (
          <div className="er-arten">
            {wahl.map((bild) => (
              <button
                key={bild.v}
                type="button"
                onClick={() => {
                  setze((x) => setzeBild(x, teil.id, bild));
                  setBilder(false);
                }}
              >
                <SpeicherSymbol bild={bild} />
                {bild.l}
              </button>
            ))}
          </div>
        )}
        <p className="ui-neben ui-abstand">
          Heizschlangen sind die Wärmetauscher im Speicher. Ihre Zahl steht auf dem Typenschild oder im Datenblatt (ein
          Wärmetauscher heißt monovalent, zwei heißen bivalent). Weißt du es nicht, lass die Frage offen.
        </p>
      </>
    );
  }

  return (
    <>
      <h4 className="ui-zwischentitel">Anschlüsse</h4>
      {!anschluesse.length && <p className="ui-neben">Kein Anschluss eingetragen.</p>}
      {aktiv(anlage)
        .filter((x) => x.art === "heizstab" && x.ziele.some((z) => z.zu === teil.id))
        .map((x) => (
          <div key={x.id} className="ui-wahlzeile">
            <div>
              {x.name}
              <div className="ui-neben">
                eingebaut, {stabLage(x)}. Er sitzt in einer eigenen Öffnung und braucht hier keinen Anschluss.
              </div>
            </div>
          </div>
        ))}
      {anschluesse.map((anschluss) => (
        <div key={anschluss.id} className="ui-wahlzeile">
          <div className="ui-reihe">
            <select
              className="ui-auswahl"
              aria-label="Art des Anschlusses"
              value={anschluss.typ}
              onChange={(e) =>
                neu(
                  anschluesse.map((y) =>
                    y.id === anschluss.id ? { ...y, typ: e.target.value as Anschluss["typ"] } : y,
                  ),
                )
              }
            >
              {Object.entries(ANSCHLUSS).map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
            <select
              className="ui-auswahl"
              aria-label="Höhe im Speicher"
              value={anschluss.hoehe ?? ""}
              onChange={(e) =>
                neu(
                  anschluesse.map((y) => {
                    if (y.id !== anschluss.id) return y;
                    const { hoehe: _h, ...r } = y;
                    return e.target.value ? { ...r, hoehe: e.target.value as Anschluss["hoehe"] } : r;
                  }),
                )
              }
            >
              <option value="">Höhe unbekannt</option>
              {Object.entries(HOEHEN).map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div className="ui-reihe">
            <span className="ui-neben">
              {anlage.teile
                .filter((y) => y.ziele.some((z) => z.zu === teil.id && z.anschluss === anschluss.id))
                .map((y) => y.name)
                .join(", ") || "frei"}
            </span>
            <button
              type="button"
              className="ui-btn"
              onClick={() => neu(anschluesse.filter((y) => y.id !== anschluss.id))}
            >
              Entfernen
            </button>
          </div>
        </div>
      ))}
      <div className="ui-reihe ui-abstand">
        <button
          type="button"
          className="ui-btn"
          onClick={() => neu([...anschluesse, { id: neueId("a"), typ: "wendel" }])}
        >
          Anschluss hinzufügen
        </button>
        <button type="button" className="ui-btn" onClick={() => setBilder(true)}>
          Anderes Bild wählen
        </button>
      </div>
      {anschluesse.length > 0 && lader.length > 0 && (
        <>
          <h4 className="ui-zwischentitel">Wer lädt worüber?</h4>
          {lader.map((x) => (
            <div key={x.id} className="an-ziel">
              <span>{x.name}</span>
              <AnschlussWahl anlage={anlage} erzeuger={x} speicher={teil} setze={setze} />
            </div>
          ))}
        </>
      )}
    </>
  );
}

// --- Wohin liefert ein Gerät? ---
const FRAGE: Partial<Record<Teil["art"], string>> = {
  speicher: "Wen versorgt der Speicher?",
  smgw: "Womit ist das Gateway verbunden?",
  steuerbox: "Welche Geräte begrenzt sie?",
  lueftung: "Wohin führt die Lüftung?",
  heizkreis: "Welche Räume versorgt er?",
  pv: "Hängt ein Gerät direkt an der PV-Anlage?",
  wechselrichter: "Welche Batterie hängt daran?",
  wallbox: "Welches Auto lädt hier?",
  lager: "Welchen Kessel versorgt es?",
  frischwasser: "Wohin geht das Warmwasser?",
};

function Ziele({ anlage, baustein, setze }: { anlage: Anlage; baustein: Teil; setze: Setze }) {
  const arten = ARTEN[baustein.art].ziele;
  const teile = aktiv(anlage).filter((x) => x.id !== baustein.id && arten.includes(x.art));
  const wahl = [
    ...teile.map((x) => [x.id, x.name] as const),
    ...(arten.includes(RAEUME)
      ? [[RAEUME, teile.some((x) => x.art === "raum") ? "Räume allgemein" : "Räume"] as const]
      : []),
  ];

  if (!arten.length) return null;
  const hat = (id: string) => baustein.ziele.some((z) => z.zu === id);
  const ziele = (z: Teil["ziele"]) => setze((x) => aendere(x, baustein.id, { ziele: z }));
  if (!wahl.length) {
    return ["heizkreis", "pv", "wechselrichter", "wallbox", "lager", "smgw", "steuerbox"].includes(
      baustein.art,
    ) ? null : (
      <p className="ui-neben ui-abstand">
        Es gibt noch nichts, wohin {baustein.name} liefern kann. Trage zuerst{" "}
        {arten.includes("zapfstellen") && !arten.includes("heizkreis")
          ? "Zapfstellen"
          : "einen Heizkreis oder Speicher"}{" "}
        ein.
      </p>
    );
  }

  return (
    <>
      <h4 className="ui-zwischentitel">{FRAGE[baustein.art] ?? "Wohin liefert das Gerät?"}</h4>
      {wahl.map(([id, name]) => {
        const zielteil = teil(anlage, id);
        const ziel = baustein.ziele.find((y) => y.zu === id);
        const frei = zielteil ? freieAnschluesse(anlage, baustein, zielteil) : [];
        return (
          <div key={id} className="an-ziel">
            <Haken
              aktiv={hat(id)}
              label={name}
              onChange={(aktiv) =>
                ziele(
                  aktiv
                    ? [
                        ...baustein.ziele,
                        {
                          zu: id,
                          ...(zielteil && brauchtAnschluss(baustein, zielteil) && frei.length === 1
                            ? { anschluss: frei[0].id }
                            : {}),
                        },
                      ]
                    : baustein.ziele.filter((y) => y.zu !== id),
                )
              }
            />
            {ziel && zielteil && brauchtAnschluss(baustein, zielteil) && (
              <AnschlussWahl anlage={anlage} erzeuger={baustein} speicher={zielteil} setze={setze} />
            )}
          </div>
        );
      })}
    </>
  );
}

const EINBAU: Teil["art"][] = ["heizstab", "speicher"];

const STROM: Teil["art"][] = [
  "waermepumpe",
  "wwwp",
  "heizstab",
  "durchlauferhitzer",
  "direktheizung",
  "klima",
  "lueftung",
  "pv",
  "batterie",
  "wallbox",
  "verbraucher",
  "zaehler",
  "wechselrichter",
  "bhkw",
  "wind",
];

// Wer heizt oder kühlt diesen Raum? Gespeichert wird das beim Heizkreis oder Gerät. Wer nur „die Räume“ versorgte,
// versorgt danach die genannten.
function Beheizt({ anlage, teil, setze }: { anlage: Anlage; teil: Teil; setze: Setze }) {
  const teile = aktiv(anlage).filter((x) => ARTEN[x.art].ziele.includes("raum"));
  if (!teile.length) return null;
  const verknuepfe = (x: Teil, an: boolean) =>
    setze((n) =>
      aendere(n, x.id, {
        ziele: an
          ? [...(x.art === "lueftung" ? x.ziele : x.ziele.filter((z) => z.zu !== RAEUME)), { zu: teil.id }]
          : x.ziele.filter((z) => z.zu !== teil.id),
      }),
    );

  return (
    <Abschnitt
      titel="Wer heizt, kühlt oder lüftet diesen Raum?"
      zusatz={
        teile
          .filter((x) => x.ziele.some((z) => z.zu === teil.id))
          .map((x) => x.name)
          .join(", ") || "noch niemand"
      }
    >
      {teile.map((x) => (
        <div key={x.id} className="an-ziel">
          <Haken aktiv={x.ziele.some((z) => z.zu === teil.id)} label={x.name} onChange={(an) => verknuepfe(x, an)} />
        </div>
      ))}
    </Abschnitt>
  );
}

// Ein Zwischenzähler misst Geräte, die am Hausnetz hängen. Gespeichert wird das beim Gerät, wie unter „Strom wird
// gezählt von“.
function GezaehlteGeraete({ anlage, teil, setze }: { anlage: Anlage; teil: Teil; setze: Setze }) {
  const teile = aktiv(anlage).filter((x) => x.id !== teil.id && STROM.includes(x.art) && x.id !== teil.hinter);
  if (!teile.length) return null;
  const verknuepfe = (id: string, an: boolean) =>
    setze((x) => ({
      ...x,
      teile: x.teile.map((y) => {
        if (y.id !== id) return y;
        const { hinter: _alt, ...r } = y;
        return an ? { ...r, hinter: teil.id } : r;
      }),
    }));

  const erst = teile.filter((x) => x.art !== "verbraucher");
  const rest = teile.filter((x) => x.art === "verbraucher");
  const zeile = (x: Teil) => (
    <div key={x.id} className="an-ziel">
      <Haken aktiv={x.hinter === teil.id} label={x.name} onChange={(an) => verknuepfe(x.id, an)} />
    </div>
  );

  return (
    <>
      <h4 className="ui-zwischentitel">Welche Geräte zählt er?</h4>
      <p className="ui-neben">
        Im Stromschema stehen sie dann in einem gemeinsamen Kästchen mit dem Wert dieses Zählers.
      </p>
      {erst.map(zeile)}
      {rest.length > 0 && (
        <details className="qu-mehr" open={rest.some((x) => x.hinter === teil.id)}>
          <summary>Einzelne Verbraucher</summary>
          {rest.map(zeile)}
        </details>
      )}
    </>
  );
}

// Alle Angaben zu einem Baustein: Werte, Verbindungen, Zähler und Quellen.
export function TeilFormular({
  anlage,
  teil,
  setze,
  quellen,
  onWeg,
  mitte,
}: {
  mitte?: ReactNode;
  anlage: Anlage;
  teil: Teil;
  setze: Setze;
  quellen: Array<{ id: string; label: string }>;
  onWeg?: () => void;
}) {
  const set = (p: Partial<Teil>) => setze((x) => aendere(x, teil.id, p));
  const wps = aktiv(anlage).filter((x) => x.id !== teil.id && (x.art === "waermepumpe" || x.art === "wwwp"));
  const zaehler = aktiv(anlage).filter((x) => x.id !== teil.id && x.art === "zaehler");
  const daten = (teil.quellen ?? []).flatMap((q) => quellen.filter((x) => x.id === q).map((x) => x.label));
  const verweis = (k: "eingebautIn" | "hinter", v: string) =>
    setze((x) => ({
      ...x,
      teile: x.teile.map((y) => {
        if (y.id !== teil.id) return y;
        const { [k]: _alt, ...r } = y;
        return v ? { ...r, [k]: v } : r;
      }),
    }));

  return (
    <div className="an-formular">
      <Formular>
        <TextFeld label="Name" wert={teil.name} hinweis="frei wählbar" onChange={(name) => set({ name })} />
      </Formular>
      <Umschalter
        label="Zustand"
        optionen={[
          { v: "betrieb", l: "In Betrieb" },
          { v: "geplant", l: "Geplant" },
          { v: "stillgelegt", l: "Stillgelegt" },
        ]}
        wert={teil.status}
        onChange={(status: Status) => set({ status })}
      />
      <Angaben
        liste={felder(teil).filter((f) => !f.geometrie)}
        werte={teil.werte}
        onChange={(werte) => set({ werte })}
      />
      {teil.art === "speicher" && (
        <>
          <SpeicherGeometrie anlage={anlage} teil={teil} setze={setze} />
          <SpeicherFormular anlage={anlage} teil={teil} setze={setze} />
        </>
      )}
      {teil.art === "pv" && <PvStraenge teil={teil} setze={setze} />}
      {mitte}
      <Ziele anlage={anlage} baustein={teil} setze={setze} />
      {["netz", "zaehler", "wasser"].includes(teil.art) && (
        <p className="ui-neben">
          Zählernummer, Einbau und Tausch stehen unter{" "}
          {teil.art === "wasser" ? (
            <a href="#/wassertarif">Wassertarif & Zähler</a>
          ) : (
            <a href="#/energiekosten">Stromtarif & Zähler</a>
          )}
          .
        </p>
      )}
      {teil.art === "heizstab" && <HeizstabHoehe anlage={anlage} heizstab={teil} setze={setze} />}
      {teil.art === "raum" && <Beheizt anlage={anlage} teil={teil} setze={setze} />}
      {teil.art === "zaehler" && <GezaehlteGeraete anlage={anlage} teil={teil} setze={setze} />}
      <details className="qu-mehr">
        <summary>Weitere Angaben</summary>
        <Formular>
          {EINBAU.includes(teil.art) && wps.length > 0 && (
            <WahlFeld
              label="Eingebaut in"
              wert={teil.eingebautIn ?? ""}
              optionen={[
                ["", "eigenständig"],
                ...wps.map((x) => [x.id, `Innengerät von ${x.name}`] as [string, string]),
              ]}
              onChange={(v) => verweis("eingebautIn", v)}
            />
          )}
          {STROM.includes(teil.art) && zaehler.length > 0 && (
            <WahlFeld
              label="Strom wird gezählt von"
              wert={teil.hinter ?? ""}
              optionen={[["", "dem Hauszähler"], ...zaehler.map((x) => [x.id, x.name] as [string, string])]}
              onChange={(v) => verweis("hinter", v)}
            />
          )}
          <DatumFeld label="In Betrieb seit" wert={teil.seit} onChange={(seit) => set({ seit: seit || undefined })} />
          {teil.status === "stillgelegt" && (
            <DatumFeld label="Stillgelegt am" wert={teil.bis} onChange={(bis) => set({ bis: bis || undefined })} />
          )}
        </Formular>
        <p className="ui-neben">{daten.length ? `Messwerte aus: ${daten.join(", ")}` : "Noch keine Messwerte."}</p>
      </details>
      <button
        type="button"
        className="ui-btn gefahr ui-abstand"
        onClick={() => {
          if (window.confirm(`„${teil.name}“ entfernen? Quellen und Messwerte bleiben erhalten.`)) {
            setze((x) => ohne(x, teil.id));
            onWeg?.();
          }
        }}
      >
        Entfernen
      </button>
    </div>
  );
}

// Kleines Schild neben einem Namen.
export const Marke = ({ children }: { children: ReactNode }) => <span className="ui-marke">{children}</span>;
