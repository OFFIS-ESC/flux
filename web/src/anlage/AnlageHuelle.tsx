// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gebäudehülle erfassen: Aufbauten für das ganze Haus und Außenflächen je Raum. Gerechnet wird damit auf der Seite
// „Heizlast“.

import { zahlText } from "../ui/chartUtils";
import { Abschnitt, type Setze } from "./AnlageTeile";
import type { AnlageStand } from "./anlageStand";
import { aendere, neueId, type Anlage, type Teil } from "../../../server/src/gemeinsam/anlage/modell";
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
} from "../../../server/src/gemeinsam/anlage/huelle";
import { wandModell, wandM2 } from "../../../server/src/gemeinsam/anlage/dach";
import { Hinweisbox, Karte, Klappzeile } from "../ui/Bausteine";
import { Feld, Formular, Haken, TextFeld, WahlFeld, ZahlFeld } from "../ui/Formular";

const zahl = (v: number | ""): number | undefined => (v === "" ? undefined : v);
const flaechentext = (x: number | null) => (x == null ? "Größe fehlt" : `${zahlText(x, 1)} m²`);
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
            {n} ({zahlText(l, l < 0.1 ? 3 : 2)})
          </option>
        ))}
      </optgroup>
    ))}
    <option value={LUFT}>{LUFT}</option>
    <option value={EIGEN}>anderes Material</option>
  </>
);

function Schichten({ aufbau, setze }: { aufbau: Aufbau; setze: (f: (x: Aufbau) => Aufbau) => void }) {
  const schichtliste = aufbau.schichten!;
  const neu = (f: (l: Schicht[]) => Schicht[]) =>
    setze((z) => {
      const schichten = f(z.schichten ?? []);
      return { ...z, schichten, u: uWert(z.art, schichten, z.hinterlueftet) ?? undefined };
    });

  const passeAn = (id: string, p: Partial<Schicht>) => neu((y) => y.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const waehle = (id: string, v: string) => {
    const m = MATERIALIEN.find(([n]) => n === v);
    passeAn(
      id,
      v === LUFT
        ? { name: LUFT, r: 0.16, lambda: undefined, dicke: undefined, holz: undefined }
        : { name: m ? m[0] : "", lambda: m?.[1], r: undefined },
    );
  };

  return (
    <>
      <h4 className="ui-zwischentitel">Schichten von innen nach außen</h4>
      {(aufbau.art === "dach" || aufbau.art === "wand") && (
        <Haken
          aktiv={aufbau.hinterlueftet === true}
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
      {schichtliste.map((schicht, i) => {
        const luft = schicht.r != null;
        const bekannt = MATERIALIEN.some(([n]) => n === schicht.name);
        return (
          <div key={schicht.id} className="an-oeffnung">
            <div className="ui-wahlzeile">
              <b>
                {i + 1}. {schicht.name || "Schicht"}
              </b>
              <button
                type="button"
                className="ui-btn"
                aria-label={`Schicht ${i + 1} entfernen`}
                onClick={() => neu((y) => y.filter((z) => z.id !== schicht.id))}
              >
                Entfernen
              </button>
            </div>
            <Formular>
              <Feld label="Material">
                <select
                  className="ui-eingabe"
                  value={luft ? LUFT : bekannt ? schicht.name : EIGEN}
                  onChange={(e) => waehle(schicht.id, e.target.value)}
                >
                  <Stoffe />
                </select>
              </Feld>
              {!luft && !bekannt && (
                <TextFeld label="Bezeichnung" wert={schicht.name} onChange={(name) => passeAn(schicht.id, { name })} />
              )}
              {luft ? (
                <ZahlFeld
                  label="Wärmedurchlasswiderstand"
                  einheit="m²K/W"
                  min={0}
                  max={20}
                  wert={schicht.r ?? ""}
                  onChange={(v) => passeAn(schicht.id, { r: v === "" ? 0 : v })}
                />
              ) : (
                <>
                  <ZahlFeld
                    label="Dicke"
                    einheit="cm"
                    min={0}
                    max={500}
                    wert={schicht.dicke ?? ""}
                    onChange={(v) => passeAn(schicht.id, { dicke: zahl(v) })}
                  />
                  <ZahlFeld
                    label="Wärmeleitfähigkeit"
                    einheit="W/(mK)"
                    min={0}
                    max={500}
                    wert={schicht.lambda ?? ""}
                    onChange={(v) => passeAn(schicht.id, { lambda: zahl(v) })}
                  />
                  {(aufbau.art === "dach" ||
                    aufbau.art === "decke" ||
                    aufbau.art === "wand" ||
                    aufbau.art === "innenwand") && (
                    <ZahlFeld
                      label="Holzanteil"
                      einheit="%"
                      min={0}
                      max={100}
                      hinweis="wenn Balken oder Sparren in der Schicht liegen"
                      wert={schicht.holz ?? ""}
                      onChange={(v) => passeAn(schicht.id, { holz: zahl(v) })}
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
          onChange={(ereignis) => {
            const auswahlwert = ereignis.target.value;
            const material = MATERIALIEN.find(([n]) => n === auswahlwert);
            if (auswahlwert) {
              neu((y) => [
                ...y,
                {
                  id: neueId("sch"),
                  ...(auswahlwert === LUFT
                    ? { name: LUFT, r: 0.16 }
                    : { name: material ? material[0] : "", lambda: material?.[1] }),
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
            if (!schichtliste.length || window.confirm("Die Schichten entfernen und nur den U-Wert behalten?")) {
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
export function AusweisKarte({ stand, anlage }: { stand: AnlageStand; anlage: Anlage }) {
  const gebaeude = anlage.gebaeude;
  const zahlwert = (k: string) => (typeof gebaeude[k] === "number" ? (gebaeude[k] as number) : "");
  const set = (k: string, v: number | string) =>
    stand.setze((x) => {
      const { [k]: _alt, ...r } = x.gebaeude;
      return { ...x, gebaeude: v === "" ? r : { ...r, [k]: v } };
    });

  const art = String(gebaeude.ausweis ?? "") as "" | "bedarf" | "verbrauch";
  const nutz = zahlwert("nutzflaeche");
  const teiler = gebaeude.keller === "warm" && gebaeude.typ !== "mfh" && gebaeude.typ !== "wohnung" ? 1.35 : 1.2;
  const wohn = nutz ? Math.round(nutz / teiler) : null;
  const uWerte = (["wand", "dach", "decke", "boden", "fenster", "tuer"] as AufbauArt[]).map(
    (k) => [k, (anlage.aufbauten ?? []).filter((x) => x.art === k)] as const,
  );
  const angaben = [nutz, zahlwert("endenergie"), zahlwert("ht"), zahlwert("n50")].filter((x) => x !== "").length;
  const setzeU = (art: AufbauArt, v: number | "") =>
    stand.setze((x) => {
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
          angaben
            ? `${angaben} ${angaben === 1 ? "Wert" : "Werte"} eingetragen`
            : "aus Energieausweis, Wärmeschutznachweis oder Blower-Door-Test"
        }
        wert={zahlwert("endenergie") !== "" ? `Klasse ${effizienzklasse(zahlwert("endenergie") as number)}` : undefined}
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
            wert={zahlwert("baujahr")}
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
        {wohn && zahlwert("flaeche") === "" && (
          <div className="ui-wahlzeile">
            <div>
              Daraus folgen etwa <b>{zahlText(wohn, 0)} m²</b> Wohnfläche.
              <div className="ui-neben">
                Gebäudenutzfläche geteilt durch {zahlText(teiler, 2)}. Kennst du die Wohnfläche, trage sie unter „Dein
                Haus“ ein.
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
            wert={zahlwert("endenergie")}
            hinweis="Zahl am Pfeil über der Farbskala"
            onChange={(v) => set("endenergie", v)}
          />
          {art !== "verbrauch" && (
            <ZahlFeld
              label="Energetische Qualität der Gebäudehülle H′T"
              einheit="W/(m²K)"
              min={0}
              max={5}
              wert={zahlwert("ht")}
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
            wert={zahlwert("n50")}
            hinweis="Mittelwert aus Über- und Unterdruck"
            onChange={(v) => set("n50", v)}
          />
        </Formular>
        <h4 className="ui-zwischentitel">Wärmeschutznachweis, U-Werte</h4>
        <Formular>
          {uWerte.map(([aufbauArt, aufbauten]) => (
            <ZahlFeld
              key={aufbauArt}
              label={aufbauArt === "decke" ? "Oberste Geschossdecke" : AUFBAUTEN[aufbauArt]}
              einheit="W/(m²K)"
              min={0}
              max={10}
              disabled={aufbauten.length > 1 || !!aufbauten[0]?.schichten}
              hinweis={
                aufbauten.length > 1
                  ? `${aufbauten.length} Aufbauten angelegt, ändere sie dort`
                  : aufbauten[0]?.schichten
                    ? "aus Schichten berechnet"
                    : aufbauten[0]?.vorlage
                      ? "aus der Vorlage zum Baujahr"
                      : undefined
              }
              wert={aufbauten.length === 1 ? (aufbauten[0].u ?? "") : ""}
              onChange={(v) => setzeU(aufbauArt, v)}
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
export function AufbautenKarte({ stand, anlage }: { stand: AnlageStand; anlage: Anlage }) {
  const aufbauten = anlage.aufbauten ?? [];
  const baujahrWerte = vorlage(anlage.gebaeude);
  const fehlt = baujahrWerte
    ? (Object.keys(AUFBAUTEN) as AufbauArt[]).filter((k) => !aufbauten.some((x) => x.art === k))
    : [];
  const neu = (f: (l: Aufbau[]) => Aufbau[]) => stand.setze((x) => ({ ...x, aufbauten: f(x.aufbauten ?? []) }));
  const nutzt = (id: string) =>
    anlage.teile.reduce(
      (n, t) =>
        n + (t.flaechen ?? []).filter((f) => f.aufbau === id || f.oeffnungen?.some((o) => o.aufbau === id)).length,
      0,
    );

  return (
    <Karte
      titel="Aufbauten"
      zusatz={aufbauten.length ? String(aufbauten.length) : undefined}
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
      {aufbauten.map((aufbau) => (
        <Klappzeile
          key={aufbau.id}
          name={aufbau.name || AUFBAUTEN[aufbau.art]}
          neben={[
            aufbau.name !== AUFBAUTEN[aufbau.art] && AUFBAUTEN[aufbau.art],
            aufbau.vorlage && "Wert aus der Vorlage",
            nutzt(aufbau.id)
              ? `an ${nutzt(aufbau.id)} ${nutzt(aufbau.id) === 1 ? "Fläche" : "Flächen"}`
              : "noch nicht verwendet",
          ]
            .filter(Boolean)
            .join(", ")}
          wert={aufbau.u != null ? `${zahlText(aufbau.u, 2)} W/(m²K)` : "U-Wert fehlt"}
        >
          <div className="ui-wahlzeile">
            <div className="ui-neben">{AUFBAUTEN[aufbau.art]}</div>
            <button
              type="button"
              className="ui-btn"
              aria-label={`${aufbau.name} entfernen`}
              onClick={() => {
                if (!nutzt(aufbau.id) || window.confirm(`„${aufbau.name}“ wird noch verwendet. Trotzdem entfernen?`)) {
                  neu((y) => y.filter((z) => z.id !== aufbau.id));
                }
              }}
            >
              Entfernen
            </button>
          </div>
          <Formular>
            <TextFeld
              label="Name"
              wert={aufbau.name}
              onChange={(name) => neu((y) => y.map((z) => (z.id === aufbau.id ? { ...z, name } : z)))}
            />
            <ZahlFeld
              label="U-Wert"
              einheit="W/(m²K)"
              min={0}
              max={10}
              disabled={!!aufbau.schichten}
              hinweis={aufbau.schichten ? "aus den Schichten berechnet" : undefined}
              wert={aufbau.u ?? ""}
              onChange={(u) =>
                neu((y) =>
                  y.map((z) => {
                    if (z.id !== aufbau.id) return z;
                    const { vorlage: _v, ...r } = z;
                    return { ...r, u: zahl(u) };
                  }),
                )
              }
            />
            {aufbau.art === "fenster" && (
              <ZahlFeld
                label="g-Wert"
                min={0}
                max={1}
                platzhalter={zahlText(gWert(aufbau), 2)}
                hinweis="Anteil der Sonnenwärme, der durchs Glas kommt, steht im Datenblatt"
                wert={aufbau.g ?? ""}
                onChange={(g) => neu((y) => y.map((z) => (z.id === aufbau.id ? { ...z, g: zahl(g) } : z)))}
              />
            )}
          </Formular>
          {aufbau.schichten ? (
            <Schichten aufbau={aufbau} setze={(f) => neu((y) => y.map((z) => (z.id === aufbau.id ? f(z) : z)))} />
          ) : (
            aufbau.art !== "fenster" &&
            aufbau.art !== "tuer" && (
              <button
                type="button"
                className="ui-btn ui-abstand"
                onClick={() =>
                  neu((y) =>
                    y.map((z) => {
                      if (z.id !== aufbau.id) return z;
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
      {!aufbauten.length && <p className="ui-neben">Noch kein Aufbau angelegt.</p>}
      {!baujahrWerte && (
        <p className="ui-neben">Mit Baujahr oder energetischem Standard schlägt FLUX übliche U-Werte vor.</p>
      )}
      <div className="ui-reihe ui-abstand">
        {baujahrWerte && fehlt.length > 0 && (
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
                  u: baujahrWerte.werte[art],
                  vorlage: true,
                })),
              ])
            }
          >
            Vorlagen „{baujahrWerte.l}“ übernehmen
          </button>
        )}
        <select
          className="ui-auswahl"
          aria-label="Aufbau hinzufügen"
          value=""
          onChange={(ereignis) => {
            const art = ereignis.target.value as AufbauArt;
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
  anlage,
  art,
  wert,
  onChange,
}: {
  anlage: Anlage;
  art: AufbauArt;
  wert?: string;
  onChange: (v?: string) => void;
}) {
  const aufbauten = (anlage.aufbauten ?? []).filter((x) => x.art === art);
  return (
    <WahlFeld
      label="Aufbau"
      wert={wert ?? ""}
      hinweis={aufbauten.length ? undefined : "lege ihn zuerst unter Haus, Aufbauten an"}
      optionen={[
        ["", "bitte wählen"],
        ...aufbauten.map((x) => [x.id, `${x.name}${x.u != null ? ` (${zahlText(x.u, 2)})` : ""}`] as [string, string]),
      ]}
      onChange={(v) => onChange(v || undefined)}
    />
  );
}

// Außenflächen eines Raums mit Fenstern und Türen.
export function Aussenflaechen({ anlage, teil, setze }: { anlage: Anlage; teil: Teil; setze: Setze }) {
  const flaechen = teil.flaechen;
  const hoehe = raumhoehe(teil);
  const quadratmeter = raumflaeche(teil);
  const modell = wandModell(anlage);
  const neu = (f: (l: Flaeche[]) => Flaeche[] | undefined) =>
    setze((x) => {
      const r = x.teile.find((y) => y.id === teil.id);
      return r ? aendere(x, teil.id, { flaechen: f(r.flaechen ?? []) }) : x;
    });

  const passeAn = (id: string, p: Partial<Flaeche>) => neu((x) => x.map((f) => (f.id === id ? { ...f, ...p } : f)));
  const wand = (r?: Richtung): Flaeche => ({
    id: neueId("fl"),
    art: "wand",
    grenzt: "aussen",
    ...(r ? { richtung: r } : {}),
    ...(quadratmeter ? { laenge: Math.round(Math.sqrt(quadratmeter) * 10) / 10, geschaetzt: true } : {}),
    ...einziger(anlage, "wand"),
  });

  const andere = (art: FlaechenArt): Flaeche =>
    art === "wand"
      ? wand()
      : {
          id: neueId("fl"),
          art,
          grenzt: FLAECHEN[art].grenzt[0],
          ...(FLAECHEN[art].aufRaum && quadratmeter
            ? { m2: quadratmeter, ...(art === "dach" ? { geschaetzt: true } : {}) }
            : {}),
          ...einziger(anlage, art),
        };

  const vorhanden = new Set((flaechen ?? []).filter((f) => f.art === "wand" && f.richtung).map((f) => f.richtung));
  return (
    <Abschnitt
      titel="Außenflächen"
      zusatz={
        !flaechen
          ? "noch nicht erfasst"
          : flaechen.length
            ? `${flaechen.length} ${flaechen.length === 1 ? "Fläche" : "Flächen"}`
            : "keine"
      }
    >
      <p className="ui-neben">
        Tippe an, auf welchen Seiten der Raum eine Außenwand hat.
        {quadratmeter
          ? " Die Länge schätzt FLUX zuerst aus der Raumfläche."
          : " Mit der Raumfläche schätzt FLUX auch die Länge."}
      </p>
      <div className="ui-reihe" role="group" aria-label={`Außenwände von ${teil.name}`}>
        {RICHTUNGEN.map(([richtung, richtungsname]) => (
          <button
            key={richtung}
            type="button"
            className="ui-btn"
            aria-pressed={vorhanden.has(richtung)}
            aria-label={`Außenwand nach ${richtungsname}`}
            style={vorhanden.has(richtung) ? { background: "var(--c-aktiv)", color: "#fff" } : undefined}
            onClick={() => {
              if (!vorhanden.has(richtung)) return neu((x) => [...x, wand(richtung)]);
              const f = flaechen!.find((x) => x.art === "wand" && x.richtung === richtung)!;
              if (
                (f.geschaetzt && !f.oeffnungen?.length) ||
                window.confirm(`Außenwand nach ${richtungsname} mit allen Angaben entfernen?`)
              ) {
                neu((x) => x.filter((y) => y.id !== f.id));
              }
            }}
          >
            {richtung.toUpperCase()}
          </button>
        ))}
      </div>
      {flaechen?.map((flaeche) => {
        const info = FLAECHEN[flaeche.art];
        const oeffnungen = flaeche.oeffnungen ?? [];
        const modellflaeche = wandM2(modell, teil, flaeche, hoehe);
        const brutto = modellflaeche ?? bruttoM2(flaeche, hoehe);
        const netto =
          modellflaeche != null
            ? Math.max(0, modellflaeche - oeffnungen.reduce((n, o) => n + oeffnungM2(o), 0))
            : nettoM2(flaeche, hoehe);
        const mitOe = flaeche.art === "wand" || flaeche.art === "dach";
        const setzeOe = (g: (o: Oeffnung[]) => Oeffnung[]) =>
          neu((x) => x.map((y) => (y.id === flaeche.id ? { ...y, oeffnungen: g(y.oeffnungen ?? []) } : y)));

        return (
          <div key={flaeche.id} className="an-heizflaeche">
            <div className="ui-wahlzeile">
              <div>
                <b>
                  {info.l}
                  {flaeche.richtung ? ` nach ${richtung(flaeche.richtung)}` : ""}
                </b>
                <div className="ui-neben">
                  {flaechentext(brutto)}
                  {oeffnungen.length > 0 && brutto != null && `, ohne Öffnungen ${flaechentext(netto)}`}
                  {flaeche.geschaetzt && ", geschätzt"}
                </div>
              </div>
              <button
                type="button"
                className="ui-btn"
                aria-label={`${info.l} entfernen`}
                onClick={() => {
                  if (window.confirm(`${info.l} mit allen Angaben entfernen?`))
                    neu((x) => x.filter((y) => y.id !== flaeche.id));
                }}
              >
                Entfernen
              </button>
            </div>
            <Formular>
              {info.mitRichtung && (
                <WahlFeld
                  label="Richtung"
                  wert={flaeche.richtung ?? ""}
                  optionen={[["", "bitte wählen"], ...RICHTUNGEN]}
                  onChange={(v) =>
                    passeAn(flaeche.id, { richtung: (v || undefined) as Richtung | undefined, azimut: undefined })
                  }
                />
              )}
              {flaeche.art === "wand" ? (
                <>
                  <ZahlFeld
                    label="Länge"
                    einheit="m"
                    min={0}
                    max={200}
                    wert={flaeche.laenge ?? ""}
                    onChange={(v) => passeAn(flaeche.id, { laenge: zahl(v), geschaetzt: undefined })}
                  />
                  <ZahlFeld
                    label="Höhe"
                    einheit="m"
                    min={0}
                    max={30}
                    platzhalter={zahlText(hoehe, 2)}
                    wert={flaeche.hoehe ?? ""}
                    onChange={(v) => passeAn(flaeche.id, { hoehe: zahl(v) })}
                  />
                </>
              ) : (
                <ZahlFeld
                  label="Fläche"
                  einheit="m²"
                  min={0}
                  max={10000}
                  wert={flaeche.m2 ?? ""}
                  onChange={(v) => passeAn(flaeche.id, { m2: zahl(v), geschaetzt: undefined })}
                />
              )}
              {flaeche.art === "dach" && (
                <ZahlFeld
                  label="Neigung"
                  einheit="°"
                  min={0}
                  max={90}
                  wert={flaeche.neigung ?? ""}
                  onChange={(v) => passeAn(flaeche.id, { neigung: zahl(v) })}
                />
              )}
              {info.grenzt.length > 1 && (
                <WahlFeld
                  label="Grenzt an"
                  wert={flaeche.grenzt}
                  optionen={info.grenzt.map((g) => [g, GRENZEN[g]] as [Grenze, string])}
                  onChange={(grenzt) => passeAn(flaeche.id, { grenzt })}
                />
              )}
              <AufbauWahl
                anlage={anlage}
                art={flaeche.art}
                wert={flaeche.aufbau}
                onChange={(aufbau) => passeAn(flaeche.id, { aufbau })}
              />
            </Formular>
            {oeffnungen.map((oeffnung) => {
              const aendereOeffnung = (p: Partial<Oeffnung>) =>
                setzeOe((x) => x.map((y) => (y.id === oeffnung.id ? { ...y, ...p } : y)));
              return (
                <div key={oeffnung.id} className="an-oeffnung">
                  <div className="ui-wahlzeile">
                    <div>
                      {oeffnung.art === "tuer"
                        ? "Außentür"
                        : flaeche.art === "dach"
                          ? "Dachfenster"
                          : "Fenster oder Glastür"}{" "}
                      <span className="ui-neben">{flaechentext(oeffnungM2(oeffnung) || null)}</span>
                    </div>
                    <button
                      type="button"
                      className="ui-btn"
                      onClick={() => setzeOe((x) => x.filter((y) => y.id !== oeffnung.id))}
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
                      wert={oeffnung.breite ?? ""}
                      onChange={(v) => aendereOeffnung({ breite: zahl(v) })}
                    />
                    <ZahlFeld
                      label="Höhe"
                      einheit="m"
                      min={0}
                      max={20}
                      wert={oeffnung.hoehe ?? ""}
                      onChange={(v) => aendereOeffnung({ hoehe: zahl(v) })}
                    />
                    <ZahlFeld
                      label="Anzahl"
                      min={1}
                      max={50}
                      wert={oeffnung.anzahl ?? 1}
                      onChange={(v) => aendereOeffnung({ anzahl: zahl(v) })}
                    />
                    <AufbauWahl
                      anlage={anlage}
                      art={oeffnung.art}
                      wert={oeffnung.aufbau}
                      onChange={(aufbau) => aendereOeffnung({ aufbau })}
                    />
                    {oeffnung.art === "fenster" && (
                      <WahlFeld
                        label="Verschattung"
                        wert={oeffnung.verschattung ?? ""}
                        optionen={[
                          ["", "frei"],
                          ...Object.entries(VERSCHATTUNG).map(([k, [n]]) => [k, n] as [string, string]),
                        ]}
                        onChange={(v) =>
                          aendereOeffnung({ verschattung: (v || undefined) as Verschattung | undefined })
                        }
                      />
                    )}
                  </Formular>
                </div>
              );
            })}
            {brutto != null && oeffnungen.reduce((n, o) => n + oeffnungM2(o), 0) > brutto && (
              <Hinweisbox art="fehler">Die Öffnungen sind größer als die Fläche selbst.</Hinweisbox>
            )}
            {mitOe && flaeche.grenzt === "aussen" && (
              <div className="ui-reihe ui-abstand">
                <button
                  type="button"
                  className="ui-btn"
                  onClick={() =>
                    setzeOe((x) => [...x, { id: neueId("oe"), art: "fenster", ...einziger(anlage, "fenster") }])
                  }
                >
                  Fenster hinzufügen
                </button>
                {flaeche.art === "wand" && (
                  <button
                    type="button"
                    className="ui-btn"
                    onClick={() =>
                      setzeOe((x) => [...x, { id: neueId("oe"), art: "tuer", ...einziger(anlage, "tuer") }])
                    }
                  >
                    Außentür hinzufügen
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
      {flaechen && !flaechen.length && (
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
          aria-label={`Fläche in ${teil.name} hinzufügen`}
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
        {!flaechen && (
          <button type="button" className="ui-btn" onClick={() => neu(() => [])}>
            Hat keine Außenflächen
          </button>
        )}
      </div>
    </Abschnitt>
  );
}

// Alle Außenwände und Fenster nach Himmelsrichtung. Fehlt eine Seite des Hauses, fällt es hier auf.
export function HuelleUebersicht({ anlage }: { anlage: Anlage }) {
  const raeume = anlage.teile.filter((t) => t.art === "raum" && t.status === "betrieb" && t.werte.unbeheizt !== true);
  const erfasst = raeume.filter((t) => t.flaechen);
  if (!erfasst.some((t) => t.flaechen!.length)) return null;
  const jeRichtung = new Map<string, { brutto: number; fenster: number }>();
  const plus = (k: string, b: number, f: number) => {
    const x = jeRichtung.get(k) ?? { brutto: 0, fenster: 0 };
    jeRichtung.set(k, { brutto: x.brutto + b, fenster: x.fenster + f });
  };
  const modell = wandModell(anlage);
  for (const teil of erfasst) {
    for (const flaeche of teil.flaechen!) {
      const hoehe = raumhoehe(teil);
      const brutto = wandM2(modell, teil, flaeche, hoehe) ?? bruttoM2(flaeche, hoehe) ?? 0;
      if (flaeche.grenzt !== "aussen" && flaeche.art === "wand") {
        plus("Wand am Erdreich", brutto, 0);
        continue;
      }
      plus(
        flaeche.art === "wand"
          ? `Wand nach ${richtung(flaeche.richtung) ?? "unbekannt"}`
          : flaeche.art === "dach"
            ? "Dach"
            : FLAECHEN[flaeche.art].l,
        brutto,
        (flaeche.oeffnungen ?? []).reduce((n, o) => n + oeffnungM2(o), 0),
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

  const zeilen = [...jeRichtung].sort((x, y) => folge.indexOf(x[0]) - folge.indexOf(y[0]));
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
            {zeilen.map(([k, x]) => (
              <tr key={k}>
                <th scope="row">{k}</th>
                <td>{zahlText(x.brutto, 1)}</td>
                <td>{x.fenster ? zahlText(x.fenster, 1) : "–"}</td>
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
