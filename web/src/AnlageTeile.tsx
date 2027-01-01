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
  type Feld as F,
  type Kachel,
  type SpeicherBild,
  type Status,
  type Teil,
  type Wert,
} from "./anlage/modell";
import { PvStraenge } from "./AnlagePv";
import { HeizstabHoehe, SpeicherGeometrie, stabLage } from "./AnlageSpeicher";
import { Umschalter } from "./ui/Bausteine";
import { DatumFeld, Formular, Haken, TextFeld, WahlFeld, ZahlFeld } from "./ui/Formular";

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
  f,
  wert,
  onChange,
}: {
  f: F;
  wert: Wert | undefined;
  onChange: (v: Wert | undefined) => void;
}) {
  if (f.typ === "zahl") {
    return (
      <ZahlFeld
        label={f.l}
        einheit={f.einheit || undefined}
        min={f.min ?? 0}
        hinweis={f.hinweis ?? (f.wichtig ? "leer lassen, wenn unbekannt" : undefined)}
        wert={typeof wert === "number" ? wert : ""}
        onChange={(v) => onChange(v === "" ? undefined : v)}
      />
    );
  }

  const opt: Array<[string, string]> =
    f.typ === "ja"
      ? [
          ["ja", "ja"],
          ["nein", "nein"],
        ]
      : f.optionen!;

  const w = wert == null ? "" : wert === true ? "ja" : wert === false ? "nein" : String(wert);
  return (
    <WahlFeld
      label={f.l}
      hinweis={f.hinweis}
      wert={w}
      optionen={[["", "bitte wählen"], ...opt, ["?", "weiß ich nicht"]]}
      onChange={(v) => onChange(v === "" ? undefined : v === "?" ? "?" : f.typ === "ja" ? v === "ja" : v)}
    />
  );
}

// Formular aus einer Liste von Feldern des Anlagenmodells.
export function Angaben({
  liste,
  werte,
  onChange,
}: {
  liste: F[];
  werte: Record<string, Wert>;
  onChange: (w: Record<string, Wert>) => void;
}) {
  return (
    <Formular>
      {liste.map((f) => (
        <Angabe
          key={f.k}
          f={f}
          wert={werte[f.k]}
          onChange={(v) => {
            const { [f.k]: _alt, ...r } = werte;
            onChange(v === undefined ? r : { ...r, [f.k]: v });
          }}
        />
      ))}
    </Formular>
  );
}

// --- Was gibt es bei dir? ---
const BEREICHE: Bereich[] = ["Heizen", "Warmwasser", "Kühlen und Lüften", "Strom", "Laden", "Wasser und Umgebung"];

// Kacheln, um vorhandene Geräte anzukreuzen.
export function Ankreuzen({ a, setze, bereiche = BEREICHE }: { a: Anlage; setze: Setze; bereiche?: Bereich[] }) {
  const l = aktiv(a);
  const zahl = (k: Kachel) => l.filter((t) => gehoertZu(t, k));
  const weg = (k: Kachel) => {
    const t = zahl(k).at(-1);
    if (
      t &&
      ((!Object.keys(t.werte).some((f) => f !== Object.keys(k.werte ?? {})[0]) &&
        !t.ziele.length &&
        !t.quellen?.length) ||
        window.confirm(`„${t.name}“ mit allen Angaben entfernen?`))
    ) {
      setze((x) => ohne(x, t.id));
    }
  };

  return (
    <>
      {bereiche.map((b) => (
        <div key={b}>
          <h4 className="ui-zwischentitel">{b}</h4>
          <div className="an-kacheln" role="group" aria-label={b}>
            {KACHELN.filter((k) => k.bereich === b).map((k) => {
              const n = zahl(k).length;
              return (
                <div key={k.v} className={`an-kachel${n ? " an" : ""}`}>
                  <button type="button" aria-pressed={n > 0} onClick={() => (n ? weg(k) : setze((x) => plus(x, k)))}>
                    {k.l}
                  </button>
                  {n > 0 && (
                    <span className="an-anzahl">
                      <button type="button" aria-label={`${k.l}: eins weniger`} onClick={() => weg(k)}>
                        −
                      </button>
                      <b>{n}</b>
                      <button type="button" aria-label={`${k.l}: eins mehr`} onClick={() => setze((x) => plus(x, k))}>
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
export function SpeicherSymbol({ b }: { b: Pick<SpeicherBild, "werte" | "anschluesse"> }) {
  const n = b.anschluesse.filter((x) => x.typ === "wendel");
  const kombi = b.werte.inhalt === "kombi";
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
      {n.map((x, i) => (
        <Wendel key={i} y={x.hoehe === "oben" ? 16 : 54} />
      ))}
      {b.anschluesse.some((x) => x.typ === "direkt") && (
        <path
          d={`M2 ${kombi ? 42 : 18}H20m-5-4 5 4-5 4`}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.4}
          strokeLinecap="round"
        />
      )}
      {!b.anschluesse.length && <path d="M56 58H26" stroke="currentColor" strokeWidth={4} strokeLinecap="round" />}
    </svg>
  );
}

// Welchen Anschluss des Speichers nutzt das Gerät? Steht beim Gerät und beim Speicher.
function AnschlussWahl({ a, t, s, setze }: { a: Anlage; t: Teil; s: Teil; setze: Setze }) {
  const z = t.ziele.find((y) => y.zu === s.id);
  const frei = freieAnschluesse(a, t, s);
  if (!s.anschluesse) return <span className="ui-neben">Anschluss folgt beim Speicher</span>;
  if (!z || !s.anschluesse.length) return null;
  return (
    <select
      className="ui-auswahl"
      aria-label={`Anschluss von ${t.name} an ${s.name}`}
      value={z.anschluss ?? ""}
      onChange={(e) => {
        const wahl = e.target.value;
        setze((x) =>
          aendere(x, t.id, {
            ziele: (teil(x, t.id)?.ziele ?? []).map((y) => {
              if (y.zu !== s.id) return y;
              const { anschluss: _a, ...r } = y;
              return wahl ? { ...r, anschluss: wahl } : r;
            }),
          }),
        );
      }}
    >
      <option value="">Anschluss offen</option>
      {s.anschluesse
        .filter((x) => anschlussPasst(t, s, x))
        .map((x) => (
          <option key={x.id} value={x.id} disabled={!frei.includes(x) && z.anschluss !== x.id}>
            über {anschlussName(s, x.id)}
            {frei.includes(x) || z.anschluss === x.id ? "" : " (belegt)"}
          </option>
        ))}
    </select>
  );
}

function SpeicherFormular({ a, t, setze }: { a: Anlage; t: Teil; setze: Setze }) {
  const [bilder, setBilder] = useState(false);
  const l = t.anschluesse;
  const lader = aktiv(a).filter((x) => x.ziele.some((z) => z.zu === t.id) && brauchtAnschluss(x, t));
  const wahl = SPEICHERBILDER.filter(
    (b) => t.werte.inhalt == null || t.werte.inhalt === "?" || b.werte.inhalt === t.werte.inhalt,
  );

  const neu = (x: Anschluss[]) =>
    setze((y) => {
      const da = new Set(x.map((z) => z.id));
      return {
        ...aendere(y, t.id, { anschluesse: x }),
        teile: aendere(y, t.id, { anschluesse: x }).teile.map((q) => ({
          ...q,
          ziele: q.ziele.map((z) => {
            if (z.zu !== t.id || !z.anschluss || da.has(z.anschluss)) return z;
            const { anschluss: _a, ...r } = z;
            return r;
          }),
        })),
      };
    });

  if (!l || bilder) {
    return (
      <>
        <h4 className="ui-zwischentitel">Welchem Bild gleicht der Speicher?</h4>
        {!wahl.length ? (
          <button type="button" className="ui-btn" onClick={() => neu([])}>
            Anschlüsse einzeln angeben
          </button>
        ) : (
          <div className="er-arten">
            {wahl.map((b) => (
              <button
                key={b.v}
                type="button"
                onClick={() => {
                  setze((x) => setzeBild(x, t.id, b));
                  setBilder(false);
                }}
              >
                <SpeicherSymbol b={b} />
                {b.l}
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
      {!l.length && <p className="ui-neben">Kein Anschluss eingetragen.</p>}
      {aktiv(a)
        .filter((x) => x.art === "heizstab" && x.ziele.some((z) => z.zu === t.id))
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
      {l.map((x) => (
        <div key={x.id} className="ui-wahlzeile">
          <div className="ui-reihe">
            <select
              className="ui-auswahl"
              aria-label="Art des Anschlusses"
              value={x.typ}
              onChange={(e) =>
                neu(l.map((y) => (y.id === x.id ? { ...y, typ: e.target.value as Anschluss["typ"] } : y)))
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
              value={x.hoehe ?? ""}
              onChange={(e) =>
                neu(
                  l.map((y) => {
                    if (y.id !== x.id) return y;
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
              {a.teile
                .filter((y) => y.ziele.some((z) => z.zu === t.id && z.anschluss === x.id))
                .map((y) => y.name)
                .join(", ") || "frei"}
            </span>
            <button type="button" className="ui-btn" onClick={() => neu(l.filter((y) => y.id !== x.id))}>
              Entfernen
            </button>
          </div>
        </div>
      ))}
      <div className="ui-reihe ui-abstand">
        <button type="button" className="ui-btn" onClick={() => neu([...l, { id: neueId("a"), typ: "wendel" }])}>
          Anschluss hinzufügen
        </button>
        <button type="button" className="ui-btn" onClick={() => setBilder(true)}>
          Anderes Bild wählen
        </button>
      </div>
      {l.length > 0 && lader.length > 0 && (
        <>
          <h4 className="ui-zwischentitel">Wer lädt worüber?</h4>
          {lader.map((x) => (
            <div key={x.id} className="an-ziel">
              <span>{x.name}</span>
              <AnschlussWahl a={a} t={x} s={t} setze={setze} />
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

function Ziele({ a, t, setze }: { a: Anlage; t: Teil; setze: Setze }) {
  const arten = ARTEN[t.art].ziele;
  const l = aktiv(a).filter((x) => x.id !== t.id && arten.includes(x.art));
  const wahl = [
    ...l.map((x) => [x.id, x.name] as const),
    ...(arten.includes(RAEUME)
      ? [[RAEUME, l.some((x) => x.art === "raum") ? "Räume allgemein" : "Räume"] as const]
      : []),
  ];

  if (!arten.length) return null;
  const hat = (id: string) => t.ziele.some((z) => z.zu === id);
  const ziele = (z: Teil["ziele"]) => setze((x) => aendere(x, t.id, { ziele: z }));
  if (!wahl.length) {
    return ["heizkreis", "pv", "wechselrichter", "wallbox", "lager", "smgw", "steuerbox"].includes(t.art) ? null : (
      <p className="ui-neben ui-abstand">
        Es gibt noch nichts, wohin {t.name} liefern kann. Trage zuerst{" "}
        {arten.includes("zapfstellen") && !arten.includes("heizkreis")
          ? "Zapfstellen"
          : "einen Heizkreis oder Speicher"}{" "}
        ein.
      </p>
    );
  }

  return (
    <>
      <h4 className="ui-zwischentitel">{FRAGE[t.art] ?? "Wohin liefert das Gerät?"}</h4>
      {wahl.map(([id, name]) => {
        const s = teil(a, id);
        const z = t.ziele.find((y) => y.zu === id);
        const frei = s ? freieAnschluesse(a, t, s) : [];
        return (
          <div key={id} className="an-ziel">
            <Haken
              an={hat(id)}
              label={name}
              onChange={(an) =>
                ziele(
                  an
                    ? [
                        ...t.ziele,
                        {
                          zu: id,
                          ...(s && brauchtAnschluss(t, s) && frei.length === 1 ? { anschluss: frei[0].id } : {}),
                        },
                      ]
                    : t.ziele.filter((y) => y.zu !== id),
                )
              }
            />
            {z && s && brauchtAnschluss(t, s) && <AnschlussWahl a={a} t={t} s={s} setze={setze} />}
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
function Beheizt({ a, t, setze }: { a: Anlage; t: Teil; setze: Setze }) {
  const l = aktiv(a).filter((x) => ARTEN[x.art].ziele.includes("raum"));
  if (!l.length) return null;
  const um = (x: Teil, an: boolean) =>
    setze((n) =>
      aendere(n, x.id, {
        ziele: an
          ? [...(x.art === "lueftung" ? x.ziele : x.ziele.filter((z) => z.zu !== RAEUME)), { zu: t.id }]
          : x.ziele.filter((z) => z.zu !== t.id),
      }),
    );

  return (
    <Abschnitt
      titel="Wer heizt, kühlt oder lüftet diesen Raum?"
      zusatz={
        l
          .filter((x) => x.ziele.some((z) => z.zu === t.id))
          .map((x) => x.name)
          .join(", ") || "noch niemand"
      }
    >
      {l.map((x) => (
        <div key={x.id} className="an-ziel">
          <Haken an={x.ziele.some((z) => z.zu === t.id)} label={x.name} onChange={(an) => um(x, an)} />
        </div>
      ))}
    </Abschnitt>
  );
}

// Ein Zwischenzähler misst Geräte, die am Hausnetz hängen. Gespeichert wird das beim Gerät, wie unter „Strom wird
// gezählt von“.
function GezaehlteGeraete({ a, t, setze }: { a: Anlage; t: Teil; setze: Setze }) {
  const l = aktiv(a).filter((x) => x.id !== t.id && STROM.includes(x.art) && x.id !== t.hinter);
  if (!l.length) return null;
  const um = (id: string, an: boolean) =>
    setze((x) => ({
      ...x,
      teile: x.teile.map((y) => {
        if (y.id !== id) return y;
        const { hinter: _alt, ...r } = y;
        return an ? { ...r, hinter: t.id } : r;
      }),
    }));

  const erst = l.filter((x) => x.art !== "verbraucher");
  const rest = l.filter((x) => x.art === "verbraucher");
  const zeile = (x: Teil) => (
    <div key={x.id} className="an-ziel">
      <Haken an={x.hinter === t.id} label={x.name} onChange={(an) => um(x.id, an)} />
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
        <details className="qu-mehr" open={rest.some((x) => x.hinter === t.id)}>
          <summary>Einzelne Verbraucher</summary>
          {rest.map(zeile)}
        </details>
      )}
    </>
  );
}

// Alle Angaben zu einem Baustein: Werte, Verbindungen, Zähler und Quellen.
export function TeilFormular({
  a,
  t,
  setze,
  quellen,
  onWeg,
  mitte,
}: {
  mitte?: ReactNode;
  a: Anlage;
  t: Teil;
  setze: Setze;
  quellen: Array<{ id: string; label: string }>;
  onWeg?: () => void;
}) {
  const set = (p: Partial<Teil>) => setze((x) => aendere(x, t.id, p));
  const wps = aktiv(a).filter((x) => x.id !== t.id && (x.art === "waermepumpe" || x.art === "wwwp"));
  const zaehler = aktiv(a).filter((x) => x.id !== t.id && x.art === "zaehler");
  const daten = (t.quellen ?? []).flatMap((q) => quellen.filter((x) => x.id === q).map((x) => x.label));
  const verweis = (k: "eingebautIn" | "hinter", v: string) =>
    setze((x) => ({
      ...x,
      teile: x.teile.map((y) => {
        if (y.id !== t.id) return y;
        const { [k]: _alt, ...r } = y;
        return v ? { ...r, [k]: v } : r;
      }),
    }));

  return (
    <div className="an-formular">
      <Formular>
        <TextFeld label="Name" wert={t.name} hinweis="frei wählbar" onChange={(name) => set({ name })} />
      </Formular>
      <Umschalter
        label="Zustand"
        optionen={[
          { v: "betrieb", l: "In Betrieb" },
          { v: "geplant", l: "Geplant" },
          { v: "stillgelegt", l: "Stillgelegt" },
        ]}
        wert={t.status}
        onChange={(status: Status) => set({ status })}
      />
      <Angaben liste={felder(t).filter((f) => !f.geometrie)} werte={t.werte} onChange={(werte) => set({ werte })} />
      {t.art === "speicher" && (
        <>
          <SpeicherGeometrie a={a} t={t} setze={setze} />
          <SpeicherFormular a={a} t={t} setze={setze} />
        </>
      )}
      {t.art === "pv" && <PvStraenge t={t} setze={setze} />}
      {mitte}
      <Ziele a={a} t={t} setze={setze} />
      {["netz", "zaehler", "wasser"].includes(t.art) && (
        <p className="ui-neben">
          Zählernummer, Einbau und Tausch stehen unter{" "}
          {t.art === "wasser" ? (
            <a href="#/wassertarif">Wassertarif & Zähler</a>
          ) : (
            <a href="#/energiekosten">Stromtarif & Zähler</a>
          )}
          .
        </p>
      )}
      {t.art === "heizstab" && <HeizstabHoehe a={a} t={t} setze={setze} />}
      {t.art === "raum" && <Beheizt a={a} t={t} setze={setze} />}
      {t.art === "zaehler" && <GezaehlteGeraete a={a} t={t} setze={setze} />}
      <details className="qu-mehr">
        <summary>Weitere Angaben</summary>
        <Formular>
          {EINBAU.includes(t.art) && wps.length > 0 && (
            <WahlFeld
              label="Eingebaut in"
              wert={t.eingebautIn ?? ""}
              optionen={[
                ["", "eigenständig"],
                ...wps.map((x) => [x.id, `Innengerät von ${x.name}`] as [string, string]),
              ]}
              onChange={(v) => verweis("eingebautIn", v)}
            />
          )}
          {STROM.includes(t.art) && zaehler.length > 0 && (
            <WahlFeld
              label="Strom wird gezählt von"
              wert={t.hinter ?? ""}
              optionen={[["", "dem Hauszähler"], ...zaehler.map((x) => [x.id, x.name] as [string, string])]}
              onChange={(v) => verweis("hinter", v)}
            />
          )}
          <DatumFeld label="In Betrieb seit" wert={t.seit} onChange={(seit) => set({ seit: seit || undefined })} />
          {t.status === "stillgelegt" && (
            <DatumFeld label="Stillgelegt am" wert={t.bis} onChange={(bis) => set({ bis: bis || undefined })} />
          )}
        </Formular>
        <p className="ui-neben">{daten.length ? `Messwerte aus: ${daten.join(", ")}` : "Noch keine Messwerte."}</p>
      </details>
      <button
        type="button"
        className="ui-btn gefahr ui-abstand"
        onClick={() => {
          if (window.confirm(`„${t.name}“ entfernen? Quellen und Messwerte bleiben erhalten.`)) {
            setze((x) => ohne(x, t.id));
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
