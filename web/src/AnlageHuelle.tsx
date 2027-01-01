// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gebäudehülle erfassen: Aufbauten für das ganze Haus und Außenflächen je Raum. Gerechnet wird damit auf der Seite
// „Heizlast“.

import { nf } from "./chartUtils";
import { Abschnitt, type Setze } from "./AnlageTeile";
import type { AnlageStand } from "./anlageStand";
import { aendere, neueId, type Anlage, type Teil } from "./anlage/modell";
import {
  AUFBAUTEN,
  MATERIALIEN,
  VERSCHATTUNG,
  gWert,
  uWert,
  type Schicht,
  type Verschattung,
  FLAECHEN,
  GRENZEN,
  HOEHE,
  RICHTUNGEN,
  bruttoM2,
  nettoM2,
  oeffnungM2,
  vorlage,
  type Aufbau,
  type AufbauArt,
  type Flaeche,
  type FlaechenArt,
  type Grenze,
  type Oeffnung,
  type Richtung,
} from "./anlage/huelle";
import { wandModell, wandM2 } from "./anlage/dach";
import { Hinweisbox, Karte, Klappzeile } from "./ui/Bausteine";
import { Feld, Formular, Haken, TextFeld, WahlFeld, ZahlFeld } from "./ui/Formular";

const zahl = (v: number | ""): number | undefined => (v === "" ? undefined : v);
const qm = (x: number | null) => (x == null ? "Größe fehlt" : `${nf(x, 1)} m²`);
const richtung = (r?: Richtung) => RICHTUNGEN.find(([k]) => k === r)?.[1];
const raumhoehe = (t: Teil) => (typeof t.werte.hoehe === "number" ? t.werte.hoehe : HOEHE);
const raumflaeche = (t: Teil) => (typeof t.werte.flaeche === "number" ? t.werte.flaeche : undefined);

// Gibt es für diese Art genau einen Aufbau, ist er vorausgewählt. Sonst entscheidet der Nutzer.
const einziger = (a: Anlage, art: AufbauArt): { aufbau?: string } => {
  const l = (a.aufbauten ?? []).filter((x) => x.art === art);
  return l.length === 1 ? { aufbau: l[0].id } : {};
};

// Aus welchen Schichten besteht das Bauteil? Der U-Wert folgt daraus.
const LUFT = "Ruhende Luftschicht",
  EIGEN = "eigen";

const GRUPPEN = [...new Set(MATERIALIEN.map(([, , g]) => g))];

const Stoffe = () => (
  <>
    {GRUPPEN.map((g) => (
      <optgroup key={g} label={g}>
        {MATERIALIEN.filter((m) => m[2] === g).map(([n, l]) => (
          <option key={n} value={n}>
            {n} ({nf(l, l < 0.1 ? 3 : 2)})
          </option>
        ))}
      </optgroup>
    ))}
    <option value={LUFT}>{LUFT}</option>
    <option value={EIGEN}>anderes Material</option>
  </>
);

function Schichten({ x, setze }: { x: Aufbau; setze: (f: (x: Aufbau) => Aufbau) => void }) {
  const l = x.schichten!;
  const neu = (f: (l: Schicht[]) => Schicht[]) =>
    setze((z) => {
      const schichten = f(z.schichten ?? []);
      return { ...z, schichten, u: uWert(z.art, schichten, z.hinterlueftet) ?? undefined };
    });

  const um = (id: string, p: Partial<Schicht>) => neu((y) => y.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const waehle = (id: string, v: string) => {
    const m = MATERIALIEN.find(([n]) => n === v);
    um(
      id,
      v === LUFT
        ? { name: LUFT, r: 0.16, lambda: undefined, dicke: undefined, holz: undefined }
        : { name: m ? m[0] : "", lambda: m?.[1], r: undefined },
    );
  };

  return (
    <>
      <h4 className="ui-zwischentitel">Schichten von innen nach außen</h4>
      {(x.art === "dach" || x.art === "wand") && (
        <Haken
          an={x.hinterlueftet === true}
          label="außen hinterlüftet, die Schichten danach zählen nicht mit"
          onChange={(an) =>
            setze((z) => ({
              ...z,
              hinterlueftet: an || undefined,
              u: uWert(z.art, z.schichten ?? [], an) ?? undefined,
            }))
          }
        />
      )}
      {l.map((s, i) => {
        const luft = s.r != null;
        const bekannt = MATERIALIEN.some(([n]) => n === s.name);
        return (
          <div key={s.id} className="an-oeffnung">
            <div className="ui-wahlzeile">
              <b>
                {i + 1}. {s.name || "Schicht"}
              </b>
              <button
                type="button"
                className="ui-btn"
                aria-label={`Schicht ${i + 1} entfernen`}
                onClick={() => neu((y) => y.filter((z) => z.id !== s.id))}
              >
                Entfernen
              </button>
            </div>
            <Formular>
              <Feld label="Material">
                <select
                  className="ui-eingabe"
                  value={luft ? LUFT : bekannt ? s.name : EIGEN}
                  onChange={(e) => waehle(s.id, e.target.value)}
                >
                  <Stoffe />
                </select>
              </Feld>
              {!luft && !bekannt && (
                <TextFeld label="Bezeichnung" wert={s.name} onChange={(name) => um(s.id, { name })} />
              )}
              {luft ? (
                <ZahlFeld
                  label="Wärmedurchlasswiderstand"
                  einheit="m²K/W"
                  min={0}
                  max={20}
                  wert={s.r ?? ""}
                  onChange={(v) => um(s.id, { r: v === "" ? 0 : v })}
                />
              ) : (
                <>
                  <ZahlFeld
                    label="Dicke"
                    einheit="cm"
                    min={0}
                    max={500}
                    wert={s.dicke ?? ""}
                    onChange={(v) => um(s.id, { dicke: zahl(v) })}
                  />
                  <ZahlFeld
                    label="Wärmeleitfähigkeit"
                    einheit="W/(mK)"
                    min={0}
                    max={500}
                    wert={s.lambda ?? ""}
                    onChange={(v) => um(s.id, { lambda: zahl(v) })}
                  />
                  {(x.art === "dach" || x.art === "decke" || x.art === "wand" || x.art === "innenwand") && (
                    <ZahlFeld
                      label="Holzanteil"
                      einheit="%"
                      min={0}
                      max={100}
                      hinweis="wenn Balken oder Sparren in der Schicht liegen"
                      wert={s.holz ?? ""}
                      onChange={(v) => um(s.id, { holz: zahl(v) })}
                    />
                  )}
                </>
              )}
            </Formular>
          </div>
        );
      })}
      <div className="ui-reihe ui-abstand">
        <select
          className="ui-auswahl"
          aria-label="Schicht hinzufügen"
          value=""
          onChange={(e) => {
            const v = e.target.value;
            const m = MATERIALIEN.find(([n]) => n === v);
            if (v) {
              neu((y) => [
                ...y,
                {
                  id: neueId("sch"),
                  ...(v === LUFT ? { name: LUFT, r: 0.16 } : { name: m ? m[0] : "", lambda: m?.[1] }),
                },
              ]);
            }
          }}
        >
          <option value="">Schicht hinzufügen …</option>
          <Stoffe />
        </select>
        <button
          type="button"
          className="ui-btn"
          onClick={() => {
            if (!l.length || window.confirm("Die Schichten entfernen und nur den U-Wert behalten?")) {
              setze(({ schichten: _s, hinterlueftet: _h, ...z }) => z);
            }
          }}
        >
          Nur U-Wert eintragen
        </button>
      </div>
    </>
  );
}

// Energieausweis und Wärmeschutznachweis: die Angaben in der Reihenfolge, in der sie im Dokument stehen.
const KLASSEN: Array<[number, string]> = [
  [30, "A+"],
  [50, "A"],
  [75, "B"],
  [100, "C"],
  [130, "D"],
  [160, "E"],
  [200, "F"],
  [250, "G"],
  [Infinity, "H"],
];

// Klasse im Energieausweis zu einem Endenergiewert in kWh je m² und Jahr.
export const effizienzklasse = (e: number): string => KLASSEN.find(([bis]) => e <= bis)![1];

// Werte aus dem Energieausweis abtippen.
export function AusweisKarte({ s, a }: { s: AnlageStand; a: Anlage }) {
  const g = a.gebaeude;
  const w = (k: string) => (typeof g[k] === "number" ? (g[k] as number) : "");
  const set = (k: string, v: number | string) =>
    s.setze((x) => {
      const { [k]: _alt, ...r } = x.gebaeude;
      return { ...x, gebaeude: v === "" ? r : { ...r, [k]: v } };
    });

  const art = String(g.ausweis ?? "") as "" | "bedarf" | "verbrauch";
  const nutz = w("nutzflaeche");
  const teiler = g.keller === "warm" && g.typ !== "mfh" && g.typ !== "wohnung" ? 1.35 : 1.2;
  const wohn = nutz ? Math.round(nutz / teiler) : null;
  const u = (["wand", "dach", "decke", "boden", "fenster", "tuer"] as AufbauArt[]).map(
    (k) => [k, (a.aufbauten ?? []).filter((x) => x.art === k)] as const,
  );
  const da = [nutz, w("endenergie"), w("ht"), w("n50")].filter((x) => x !== "").length;
  const setzeU = (art: AufbauArt, v: number | "") =>
    s.setze((x) => {
      const l = x.aufbauten ?? [];
      const e = l.find((y) => y.art === art);
      if (!e) return v === "" ? x : { ...x, aufbauten: [...l, { id: neueId("bau"), art, name: AUFBAUTEN[art], u: v }] };
      const { vorlage: _v, ...r } = e;
      return { ...x, aufbauten: l.map((y) => (y.id === e.id ? { ...r, u: zahl(v) } : y)) };
    });

  return (
    <Karte
      titel="Energieausweis"
      info={
        <>
          <p>
            Hast du einen Energieausweis, tippe die Werte von oben nach unten ab. Alles ist freiwillig. Baujahr und
            Gebäudenutzfläche stehen auf der ersten Seite, der Rest auf Seite 2 oder 3.
          </p>
          <p>
            U-Werte stehen nicht im Energieausweis, sondern im Wärmeschutznachweis. Er gehört bei neueren Häusern zu den
            Bauunterlagen.
          </p>
          <p>
            FLUX vergleicht den Wert H′T mit der eigenen Rechnung. Liegen sie weit auseinander, stimmt bei Flächen oder
            U-Werten etwas nicht.
          </p>
        </>
      }
    >
      <Klappzeile
        name="Werte abtippen"
        neben={
          da
            ? `${da} ${da === 1 ? "Wert" : "Werte"} eingetragen`
            : "aus Energieausweis, Wärmeschutznachweis oder Blower-Door-Test"
        }
        wert={w("endenergie") !== "" ? `Klasse ${effizienzklasse(w("endenergie") as number)}` : undefined}
      >
        <h4 className="ui-zwischentitel">Energieausweis, Seite 1</h4>
        <Formular>
          <WahlFeld
            label="Art des Ausweises"
            wert={art}
            hinweis="oben auf der ersten Seite"
            optionen={[
              ["", "bitte wählen"],
              ["bedarf", "Bedarfsausweis"],
              ["verbrauch", "Verbrauchsausweis"],
            ]}
            onChange={(v) => set("ausweis", v)}
          />
          <ZahlFeld
            label="Baujahr Gebäude"
            min={0}
            max={2100}
            wert={w("baujahr")}
            onChange={(v) => set("baujahr", v)}
          />
          <ZahlFeld
            label="Gebäudenutzfläche (A_N)"
            einheit="m²"
            min={0}
            wert={nutz}
            hinweis="größer als die Wohnfläche, das ist normal"
            onChange={(v) => set("nutzflaeche", v)}
          />
        </Formular>
        {wohn && w("flaeche") === "" && (
          <div className="ui-wahlzeile">
            <div>
              Daraus folgen etwa <b>{nf(wohn, 0)} m²</b> Wohnfläche.
              <div className="ui-neben">
                Gebäudenutzfläche geteilt durch {nf(teiler, 2)}. Kennst du die Wohnfläche, trage sie unter „Dein Haus“
                ein.
              </div>
            </div>
            <button type="button" className="ui-btn" onClick={() => set("flaeche", wohn)}>
              Als beheizte Fläche übernehmen
            </button>
          </div>
        )}
        <h4 className="ui-zwischentitel">
          Energieausweis, {art === "verbrauch" ? "Seite 3" : art === "bedarf" ? "Seite 2" : "Seite 2 oder 3"}
        </h4>
        <Formular>
          <ZahlFeld
            label={art === "verbrauch" ? "Endenergieverbrauch" : "Endenergiebedarf"}
            einheit="kWh/(m²a)"
            min={0}
            max={2000}
            wert={w("endenergie")}
            hinweis="Zahl am Pfeil über der Farbskala"
            onChange={(v) => set("endenergie", v)}
          />
          {art !== "verbrauch" && (
            <ZahlFeld
              label="Energetische Qualität der Gebäudehülle H′T"
              einheit="W/(m²K)"
              min={0}
              max={5}
              wert={w("ht")}
              hinweis="der Ist-Wert, nicht der Anforderungswert"
              onChange={(v) => set("ht", v)}
            />
          )}
        </Formular>
        <h4 className="ui-zwischentitel">Blower-Door-Test</h4>
        <Formular>
          <ZahlFeld
            label="Luftdichtheit n50"
            einheit="1/h"
            min={0}
            max={50}
            wert={w("n50")}
            hinweis="Mittelwert aus Über- und Unterdruck"
            onChange={(v) => set("n50", v)}
          />
        </Formular>
        <h4 className="ui-zwischentitel">Wärmeschutznachweis, U-Werte</h4>
        <Formular>
          {u.map(([k, l]) => (
            <ZahlFeld
              key={k}
              label={k === "decke" ? "Oberste Geschossdecke" : AUFBAUTEN[k]}
              einheit="W/(m²K)"
              min={0}
              max={10}
              disabled={l.length > 1 || !!l[0]?.schichten}
              hinweis={
                l.length > 1
                  ? `${l.length} Aufbauten angelegt, ändere sie dort`
                  : l[0]?.schichten
                    ? "aus Schichten berechnet"
                    : l[0]?.vorlage
                      ? "aus der Vorlage zum Baujahr"
                      : undefined
              }
              wert={l.length === 1 ? (l[0].u ?? "") : ""}
              onChange={(v) => setzeU(k, v)}
            />
          ))}
        </Formular>
        <p className="ui-neben">
          Die U-Werte landen bei den Aufbauten. Nur diese Werte ändern die Heizlast, zusammen mit Baujahr und n50.
        </p>
      </Klappzeile>
    </Karte>
  );
}

// Aufbau von Wänden, Dach, Boden und Fenstern mit ihrem U-Wert.
export function AufbautenKarte({ s, a }: { s: AnlageStand; a: Anlage }) {
  const l = a.aufbauten ?? [];
  const v = vorlage(a.gebaeude);
  const fehlt = v ? (Object.keys(AUFBAUTEN) as AufbauArt[]).filter((k) => !l.some((x) => x.art === k)) : [];
  const neu = (f: (l: Aufbau[]) => Aufbau[]) => s.setze((x) => ({ ...x, aufbauten: f(x.aufbauten ?? []) }));
  const nutzt = (id: string) =>
    a.teile.reduce(
      (n, t) =>
        n + (t.flaechen ?? []).filter((f) => f.aufbau === id || f.oeffnungen?.some((o) => o.aufbau === id)).length,
      0,
    );

  return (
    <Karte
      titel="Aufbauten"
      zusatz={l.length ? String(l.length) : undefined}
      info={
        <>
          <p>
            Ein Aufbau beschreibt, wie gut ein Bauteil dämmt. Du legst ihn einmal an und wählst ihn dann bei den
            Außenflächen der Räume aus.
          </p>
          <p>
            Der U-Wert steht im Energieausweis, im Wärmeschutznachweis oder im Datenblatt der Fenster. Je kleiner er
            ist, desto besser dämmt das Bauteil.
          </p>
          <p>
            Die Vorlagen sind amtliche Pauschalwerte für das Baualter, ab 2009 die Werte des Referenzgebäudes. Für
            Fenster meinen sie das ganze Fenster mit Rahmen.
          </p>
          <p>
            Kennst du statt des U-Werts die Schichten, rechnet FLUX ihn nach DIN EN ISO 6946 aus. Die
            Wärmeleitfähigkeiten sind übliche Werte, genauer steht es im Datenblatt.
          </p>
        </>
      }
    >
      {l.map((x) => (
        <Klappzeile
          key={x.id}
          name={x.name || AUFBAUTEN[x.art]}
          neben={[
            x.name !== AUFBAUTEN[x.art] && AUFBAUTEN[x.art],
            x.vorlage && "Wert aus der Vorlage",
            nutzt(x.id) ? `an ${nutzt(x.id)} ${nutzt(x.id) === 1 ? "Fläche" : "Flächen"}` : "noch nicht verwendet",
          ]
            .filter(Boolean)
            .join(", ")}
          wert={x.u != null ? `${nf(x.u, 2)} W/(m²K)` : "U-Wert fehlt"}
        >
          <div className="ui-wahlzeile">
            <div className="ui-neben">{AUFBAUTEN[x.art]}</div>
            <button
              type="button"
              className="ui-btn"
              aria-label={`${x.name} entfernen`}
              onClick={() => {
                if (!nutzt(x.id) || window.confirm(`„${x.name}“ wird noch verwendet. Trotzdem entfernen?`)) {
                  neu((y) => y.filter((z) => z.id !== x.id));
                }
              }}
            >
              Entfernen
            </button>
          </div>
          <Formular>
            <TextFeld
              label="Name"
              wert={x.name}
              onChange={(name) => neu((y) => y.map((z) => (z.id === x.id ? { ...z, name } : z)))}
            />
            <ZahlFeld
              label="U-Wert"
              einheit="W/(m²K)"
              min={0}
              max={10}
              disabled={!!x.schichten}
              hinweis={x.schichten ? "aus den Schichten berechnet" : undefined}
              wert={x.u ?? ""}
              onChange={(u) =>
                neu((y) =>
                  y.map((z) => {
                    if (z.id !== x.id) return z;
                    const { vorlage: _v, ...r } = z;
                    return { ...r, u: zahl(u) };
                  }),
                )
              }
            />
            {x.art === "fenster" && (
              <ZahlFeld
                label="g-Wert"
                min={0}
                max={1}
                platzhalter={nf(gWert(x), 2)}
                hinweis="Anteil der Sonnenwärme, der durchs Glas kommt, steht im Datenblatt"
                wert={x.g ?? ""}
                onChange={(g) => neu((y) => y.map((z) => (z.id === x.id ? { ...z, g: zahl(g) } : z)))}
              />
            )}
          </Formular>
          {x.schichten ? (
            <Schichten x={x} setze={(f) => neu((y) => y.map((z) => (z.id === x.id ? f(z) : z)))} />
          ) : (
            x.art !== "fenster" &&
            x.art !== "tuer" && (
              <button
                type="button"
                className="ui-btn ui-abstand"
                onClick={() =>
                  neu((y) =>
                    y.map((z) => {
                      if (z.id !== x.id) return z;
                      const { vorlage: _v, ...r } = z;
                      return { ...r, u: undefined, schichten: [] };
                    }),
                  )
                }
              >
                Aus Schichten berechnen
              </button>
            )
          )}
        </Klappzeile>
      ))}
      {!l.length && <p className="ui-neben">Noch kein Aufbau angelegt.</p>}
      {!v && <p className="ui-neben">Mit Baujahr oder energetischem Standard schlägt FLUX übliche U-Werte vor.</p>}
      <div className="ui-reihe ui-abstand">
        {v && fehlt.length > 0 && (
          <button
            type="button"
            className="ui-btn haupt"
            onClick={() =>
              neu((y) => [
                ...y,
                ...fehlt.map((art): Aufbau => ({
                  id: neueId("bau"),
                  art,
                  name: AUFBAUTEN[art],
                  u: v.werte[art],
                  vorlage: true,
                })),
              ])
            }
          >
            Vorlagen „{v.l}“ übernehmen
          </button>
        )}
        <select
          className="ui-auswahl"
          aria-label="Aufbau hinzufügen"
          value=""
          onChange={(e) => {
            const art = e.target.value as AufbauArt;
            if (art) {
              neu((y) => [
                ...y,
                {
                  id: neueId("bau"),
                  art,
                  name:
                    AUFBAUTEN[art] +
                    (y.some((z) => z.art === art) ? ` ${y.filter((z) => z.art === art).length + 1}` : ""),
                },
              ]);
            }
          }}
        >
          <option value="">Hinzufügen …</option>
          {Object.entries(AUFBAUTEN).map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </select>
      </div>
    </Karte>
  );
}

function AufbauWahl({
  a,
  art,
  wert,
  onChange,
}: {
  a: Anlage;
  art: AufbauArt;
  wert?: string;
  onChange: (v?: string) => void;
}) {
  const l = (a.aufbauten ?? []).filter((x) => x.art === art);
  return (
    <WahlFeld
      label="Aufbau"
      wert={wert ?? ""}
      hinweis={l.length ? undefined : "lege ihn zuerst unter Haus, Aufbauten an"}
      optionen={[
        ["", "bitte wählen"],
        ...l.map((x) => [x.id, `${x.name}${x.u != null ? ` (${nf(x.u, 2)})` : ""}`] as [string, string]),
      ]}
      onChange={(v) => onChange(v || undefined)}
    />
  );
}

// Außenflächen eines Raums mit Fenstern und Türen.
export function Aussenflaechen({ a, t, setze }: { a: Anlage; t: Teil; setze: Setze }) {
  const l = t.flaechen;
  const h = raumhoehe(t);
  const m2 = raumflaeche(t);
  const modell = wandModell(a);
  const neu = (f: (l: Flaeche[]) => Flaeche[] | undefined) =>
    setze((x) => {
      const r = x.teile.find((y) => y.id === t.id);
      return r ? aendere(x, t.id, { flaechen: f(r.flaechen ?? []) }) : x;
    });

  const um = (id: string, p: Partial<Flaeche>) => neu((x) => x.map((f) => (f.id === id ? { ...f, ...p } : f)));
  const wand = (r?: Richtung): Flaeche => ({
    id: neueId("fl"),
    art: "wand",
    grenzt: "aussen",
    ...(r ? { richtung: r } : {}),
    ...(m2 ? { laenge: Math.round(Math.sqrt(m2) * 10) / 10, geschaetzt: true } : {}),
    ...einziger(a, "wand"),
  });

  const andere = (art: FlaechenArt): Flaeche =>
    art === "wand"
      ? wand()
      : {
          id: neueId("fl"),
          art,
          grenzt: FLAECHEN[art].grenzt[0],
          ...(FLAECHEN[art].aufRaum && m2 ? { m2, ...(art === "dach" ? { geschaetzt: true } : {}) } : {}),
          ...einziger(a, art),
        };

  const da = new Set((l ?? []).filter((f) => f.art === "wand" && f.richtung).map((f) => f.richtung));
  return (
    <Abschnitt
      titel="Außenflächen"
      zusatz={!l ? "noch nicht erfasst" : l.length ? `${l.length} ${l.length === 1 ? "Fläche" : "Flächen"}` : "keine"}
    >
      <p className="ui-neben">
        Tippe an, auf welchen Seiten der Raum eine Außenwand hat.
        {m2 ? " Die Länge schätzt FLUX zuerst aus der Raumfläche." : " Mit der Raumfläche schätzt FLUX auch die Länge."}
      </p>
      <div className="ui-reihe" role="group" aria-label={`Außenwände von ${t.name}`}>
        {RICHTUNGEN.map(([k, n]) => (
          <button
            key={k}
            type="button"
            className="ui-btn"
            aria-pressed={da.has(k)}
            aria-label={`Außenwand nach ${n}`}
            style={da.has(k) ? { background: "var(--c-aktiv)", color: "#fff" } : undefined}
            onClick={() => {
              if (!da.has(k)) return neu((x) => [...x, wand(k)]);
              const f = l!.find((x) => x.art === "wand" && x.richtung === k)!;
              if (
                (f.geschaetzt && !f.oeffnungen?.length) ||
                window.confirm(`Außenwand nach ${n} mit allen Angaben entfernen?`)
              ) {
                neu((x) => x.filter((y) => y.id !== f.id));
              }
            }}
          >
            {k.toUpperCase()}
          </button>
        ))}
      </div>
      {l?.map((f) => {
        const i = FLAECHEN[f.art];
        const oe = f.oeffnungen ?? [];
        const mm = wandM2(modell, t, f, h);
        const brutto = mm ?? bruttoM2(f, h);
        const netto = mm != null ? Math.max(0, mm - oe.reduce((n, o) => n + oeffnungM2(o), 0)) : nettoM2(f, h);
        const mitOe = f.art === "wand" || f.art === "dach";
        const setzeOe = (g: (o: Oeffnung[]) => Oeffnung[]) =>
          neu((x) => x.map((y) => (y.id === f.id ? { ...y, oeffnungen: g(y.oeffnungen ?? []) } : y)));

        return (
          <div key={f.id} className="an-heizflaeche">
            <div className="ui-wahlzeile">
              <div>
                <b>
                  {i.l}
                  {f.richtung ? ` nach ${richtung(f.richtung)}` : ""}
                </b>
                <div className="ui-neben">
                  {qm(brutto)}
                  {oe.length > 0 && brutto != null && `, ohne Öffnungen ${qm(netto)}`}
                  {f.geschaetzt && ", geschätzt"}
                </div>
              </div>
              <button
                type="button"
                className="ui-btn"
                aria-label={`${i.l} entfernen`}
                onClick={() => {
                  if (window.confirm(`${i.l} mit allen Angaben entfernen?`)) neu((x) => x.filter((y) => y.id !== f.id));
                }}
              >
                Entfernen
              </button>
            </div>
            <Formular>
              {i.mitRichtung && (
                <WahlFeld
                  label="Richtung"
                  wert={f.richtung ?? ""}
                  optionen={[["", "bitte wählen"], ...RICHTUNGEN]}
                  onChange={(v) => um(f.id, { richtung: (v || undefined) as Richtung | undefined, azimut: undefined })}
                />
              )}
              {f.art === "wand" ? (
                <>
                  <ZahlFeld
                    label="Länge"
                    einheit="m"
                    min={0}
                    max={200}
                    wert={f.laenge ?? ""}
                    onChange={(v) => um(f.id, { laenge: zahl(v), geschaetzt: undefined })}
                  />
                  <ZahlFeld
                    label="Höhe"
                    einheit="m"
                    min={0}
                    max={30}
                    platzhalter={nf(h, 2)}
                    wert={f.hoehe ?? ""}
                    onChange={(v) => um(f.id, { hoehe: zahl(v) })}
                  />
                </>
              ) : (
                <ZahlFeld
                  label="Fläche"
                  einheit="m²"
                  min={0}
                  max={10000}
                  wert={f.m2 ?? ""}
                  onChange={(v) => um(f.id, { m2: zahl(v), geschaetzt: undefined })}
                />
              )}
              {f.art === "dach" && (
                <ZahlFeld
                  label="Neigung"
                  einheit="°"
                  min={0}
                  max={90}
                  wert={f.neigung ?? ""}
                  onChange={(v) => um(f.id, { neigung: zahl(v) })}
                />
              )}
              {i.grenzt.length > 1 && (
                <WahlFeld
                  label="Grenzt an"
                  wert={f.grenzt}
                  optionen={i.grenzt.map((g) => [g, GRENZEN[g]] as [Grenze, string])}
                  onChange={(grenzt) => um(f.id, { grenzt })}
                />
              )}
              <AufbauWahl a={a} art={f.art} wert={f.aufbau} onChange={(aufbau) => um(f.id, { aufbau })} />
            </Formular>
            {oe.map((o) => {
              const uo = (p: Partial<Oeffnung>) => setzeOe((x) => x.map((y) => (y.id === o.id ? { ...y, ...p } : y)));
              return (
                <div key={o.id} className="an-oeffnung">
                  <div className="ui-wahlzeile">
                    <div>
                      {o.art === "tuer" ? "Außentür" : f.art === "dach" ? "Dachfenster" : "Fenster oder Glastür"}{" "}
                      <span className="ui-neben">{qm(oeffnungM2(o) || null)}</span>
                    </div>
                    <button
                      type="button"
                      className="ui-btn"
                      onClick={() => setzeOe((x) => x.filter((y) => y.id !== o.id))}
                    >
                      Entfernen
                    </button>
                  </div>
                  <Formular>
                    <ZahlFeld
                      label="Breite"
                      einheit="m"
                      min={0}
                      max={50}
                      wert={o.breite ?? ""}
                      onChange={(v) => uo({ breite: zahl(v) })}
                    />
                    <ZahlFeld
                      label="Höhe"
                      einheit="m"
                      min={0}
                      max={20}
                      wert={o.hoehe ?? ""}
                      onChange={(v) => uo({ hoehe: zahl(v) })}
                    />
                    <ZahlFeld
                      label="Anzahl"
                      min={1}
                      max={50}
                      wert={o.anzahl ?? 1}
                      onChange={(v) => uo({ anzahl: zahl(v) })}
                    />
                    <AufbauWahl a={a} art={o.art} wert={o.aufbau} onChange={(aufbau) => uo({ aufbau })} />
                    {o.art === "fenster" && (
                      <WahlFeld
                        label="Verschattung"
                        wert={o.verschattung ?? ""}
                        optionen={[
                          ["", "frei"],
                          ...Object.entries(VERSCHATTUNG).map(([k, [n]]) => [k, n] as [string, string]),
                        ]}
                        onChange={(v) => uo({ verschattung: (v || undefined) as Verschattung | undefined })}
                      />
                    )}
                  </Formular>
                </div>
              );
            })}
            {brutto != null && oe.reduce((n, o) => n + oeffnungM2(o), 0) > brutto && (
              <Hinweisbox art="fehler">Die Öffnungen sind größer als die Fläche selbst.</Hinweisbox>
            )}
            {mitOe && f.grenzt === "aussen" && (
              <div className="ui-reihe ui-abstand">
                <button
                  type="button"
                  className="ui-btn"
                  onClick={() =>
                    setzeOe((x) => [...x, { id: neueId("oe"), art: "fenster", ...einziger(a, "fenster") }])
                  }
                >
                  Fenster hinzufügen
                </button>
                {f.art === "wand" && (
                  <button
                    type="button"
                    className="ui-btn"
                    onClick={() => setzeOe((x) => [...x, { id: neueId("oe"), art: "tuer", ...einziger(a, "tuer") }])}
                  >
                    Außentür hinzufügen
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
      {l && !l.length && (
        <p className="ui-neben ui-abstand">
          Dieser Raum hat keine Außenflächen.{" "}
          <button type="button" className="ui-btn" onClick={() => neu(() => undefined)}>
            Doch, erfassen
          </button>
        </p>
      )}
      <div className="ui-reihe ui-abstand">
        <select
          className="ui-auswahl"
          aria-label={`Fläche in ${t.name} hinzufügen`}
          value=""
          onChange={(e) => {
            const art = e.target.value as FlaechenArt;
            if (art) neu((x) => [...x, andere(art)]);
          }}
        >
          <option value="">Boden, Dach oder andere Fläche …</option>
          {(Object.keys(FLAECHEN) as FlaechenArt[]).map((k) => (
            <option key={k} value={k}>
              {k === "decke"
                ? "Decke zu Dachraum oder Außenluft"
                : k === "boden"
                  ? "Boden zu Erdreich, Keller oder Außenluft"
                  : FLAECHEN[k].l}
            </option>
          ))}
        </select>
        {!l && (
          <button type="button" className="ui-btn" onClick={() => neu(() => [])}>
            Hat keine Außenflächen
          </button>
        )}
      </div>
    </Abschnitt>
  );
}

// Alle Außenwände und Fenster nach Himmelsrichtung. Fehlt eine Seite des Hauses, fällt es hier auf.
export function HuelleUebersicht({ a }: { a: Anlage }) {
  const raeume = a.teile.filter((t) => t.art === "raum" && t.status === "betrieb" && t.werte.unbeheizt !== true);
  const erfasst = raeume.filter((t) => t.flaechen);
  if (!erfasst.some((t) => t.flaechen!.length)) return null;
  const m = new Map<string, { brutto: number; fenster: number }>();
  const plus = (k: string, b: number, f: number) => {
    const x = m.get(k) ?? { brutto: 0, fenster: 0 };
    m.set(k, { brutto: x.brutto + b, fenster: x.fenster + f });
  };
  const modell = wandModell(a);
  for (const t of erfasst) {
    for (const f of t.flaechen!) {
      const h = raumhoehe(t);
      const b = wandM2(modell, t, f, h) ?? bruttoM2(f, h) ?? 0;
      if (f.grenzt !== "aussen" && f.art === "wand") {
        plus("Wand am Erdreich", b, 0);
        continue;
      }
      plus(
        f.art === "wand"
          ? `Wand nach ${richtung(f.richtung) ?? "unbekannt"}`
          : f.art === "dach"
            ? "Dach"
            : FLAECHEN[f.art].l,
        b,
        (f.oeffnungen ?? []).reduce((n, o) => n + oeffnungM2(o), 0),
      );
    }
  }

  const folge = [
    ...RICHTUNGEN.map(([, n]) => `Wand nach ${n}`),
    "Wand nach unbekannt",
    "Wand am Erdreich",
    "Dach",
    "Decke",
    "Boden",
    FLAECHEN.innenwand.l,
  ];

  const z = [...m].sort((x, y) => folge.indexOf(x[0]) - folge.indexOf(y[0]));
  return (
    <Karte
      titel="Gebäudehülle"
      zusatz={`${erfasst.length} von ${raeume.length} Räumen erfasst`}
      info={
        <p>
          Summe über alle Räume. Vergleiche sie mit deinem Haus: Fehlt eine Seite oder ist sie viel zu klein, ist bei
          einem Raum noch eine Wand offen.
        </p>
      }
    >
      <div className="ui-tabrahmen">
        <table className="ui-tab">
          <thead>
            <tr>
              <th scope="col">in m²</th>
              <th scope="col">gesamt</th>
              <th scope="col">Fenster, Türen</th>
            </tr>
          </thead>
          <tbody>
            {z.map(([k, x]) => (
              <tr key={k}>
                <th scope="row">{k}</th>
                <td>{nf(x.brutto, 1)}</td>
                <td>{x.fenster ? nf(x.fenster, 1) : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="ui-neben ui-abstand">
        Was das für jeden Raum bedeutet, zeigt die Seite <a href="#/heizlast">Heizlast</a>.
      </p>
    </Karte>
  );
}
