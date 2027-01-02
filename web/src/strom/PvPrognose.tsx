// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ertragsprognose: Werte für heute und morgen, Verlauf über zwei Tage und die
// Einstellungen zum Abruf.

import { pvFarben } from "../ui/pvFarben";
import { useCallback, useEffect, useState } from "react";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { DateNav } from "../ui/DateNav";
import { zahlText } from "../ui/chartUtils";
import { Karte, Kennzahl, Kennzahlen, Legende, Punkt, Umschalter, useAusblenden } from "../ui/Bausteine";
import { BalkenDiagramm } from "../ui/Diagramm";
import { Formular, Haken, ZahlFeld } from "../ui/Formular";
import { isoLokal, kurz, plusTage } from "../ui/zeitraum";
import { Nur } from "../rahmen/rechte";
import { sende } from "../rahmen/server";

interface Tag {
  vorhanden: boolean;
  updatedAt: string | null;
  kwhTotal: number;
  remainingKwh: number;
  anlagen: Array<{ anlageId: string; anlageName: string; slots: number[]; kwhTotal: number }>;
}

const hole = async (datum: string, stand?: string): Promise<Tag | null> => {
  try {
    const daten = await (
      await fetch(
        stand
          ? `api/pvanlagen/prognose/verlauf?date=${datum}&stand=${encodeURIComponent(stand)}`
          : `api/pvanlagen/prognose?date=${datum}`,
      )
    ).json();

    return daten.ok && (stand || daten.vorhanden) ? daten : null;
  } catch {
    return null;
  }
};

const uhr = (s: string) => new Date(s).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

export function PvPrognose({ melde }: { melde: (m: { ok: boolean; text: string }) => void }) {
  const heute = isoLokal();
  const morgen = plusTage(heute, 1);
  const [kpi, setKpi] = useState<[Tag | null, Tag | null]>([null, null]);
  const [tag, setTag] = useState(heute);
  const [tage, setTage] = useState<[Tag | null, Tag | null]>([null, null]);
  const [staende, setStaende] = useState<string[]>([]);
  const [idx, setIdx] = useState(0);
  const [alt, setAlt] = useState<Tag | null>(null);
  const [hoechst, setHoechst] = useState(0);
  const [einheit, setEinheit] = useState<"kw" | "kwh">("kw");
  const [auffrischung, setAuffrischung] = useState(0);
  const [busy, setBusy] = useState(false);
  const [minuten, setMinuten] = useState<number | null>(null);
  const [skal, setSkal] = useState<{ aktiv: boolean; prozent: number; vorhanden: boolean } | null>(null);
  const [aus, toggle] = useAusblenden();
  useEffect(() => {
    void Promise.all([hole(heute), hole(morgen)]).then(setKpi);
  }, [auffrischung, heute, morgen]);

  useEffect(() => {
    let abgebrochen = false;
    setAlt(null);
    void Promise.all([hole(tag), hole(plusTage(tag, 1))]).then((t) => {
      if (!abgebrochen) setTage(t);
    });

    fetch(`api/pvanlagen/prognose/verlauf?date=${tag}`)
      .then((r) => r.json())
      .then((j) => {
        if (abgebrochen) return;
        const z = j.zeitpunkte ?? [];
        setStaende(z);
        setIdx(z.length - 1);
        setHoechst(j.slotMax ?? 0);
      })
      .catch(() => {
        if (!abgebrochen) setStaende([]);
      });

    return () => {
      abgebrochen = true;
    };
  }, [tag, auffrischung]);

  // Früheren Prognosestand laden; der neueste ist die normale Anzeige.
  useEffect(() => {
    let abgebrochen = false;
    if (idx < 0 || idx >= staende.length - 1) {
      setAlt(null);
      return;
    }
    void hole(tag, staende[idx]).then((t) => {
      if (!abgebrochen) setAlt(t);
    });
    return () => {
      abgebrochen = true;
    };
    // oxlint-disable-next-line react/exhaustive-deps -- der Tag wechselt zusammen mit den Ständen
  }, [idx, staende]);

  useEffect(() => {
    fetch("api/state")
      .then((r) => r.json())
      .then((j) => {
        const v = Number(j.settings?.prognoseIntervalMin);
        setMinuten(v > 0 ? v : 90);
      })
      .catch(() => {});

    fetch("api/pvanlagen/prognose/skalierung")
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) setSkal(j);
      })
      .catch(() => {});
  }, []);

  const [pv, setPv] = useState<{ quellen: string[]; anlagen: Array<{ id: string; sourceIds?: string[] }> }>({
    quellen: [],
    anlagen: [],
  });

  useEffect(() => {
    let abgebrochen = false;
    const lies = (u: string) =>
      fetch(u)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    void Promise.all([lies("api/pv/month"), lies("api/pvanlagen")]).then(([m, l]) => {
      if (!abgebrochen) {
        setPv({ quellen: (m?.anlagen ?? []).map((x: { id: string }) => x.id), anlagen: Array.isArray(l) ? l : [] });
      }
    });

    return () => {
      abgebrochen = true;
    };
  }, [auffrischung]);

  const abrufen = async () => {
    setBusy(true);
    let daten: any;
    try {
      daten = await (await fetch("api/pvanlagen/forecast")).json();
    } catch {
      daten = { ok: false, error: "FLUX ist nicht erreichbar" };
    }

    melde(
      daten.ok
        ? { ok: true, text: "Prognose abgerufen." }
        : { ok: false, text: `Prognose nicht abgerufen: ${daten.error}` },
    );
    setBusy(false);
    setAuffrischung((x) => x + 1);
  };

  const [prognoseHeute, prognoseMorgen] = kpi;
  const slot = Math.floor((new Date().getHours() * 60 + new Date().getMinutes()) / 15);
  const faktor = einheit === "kw" ? 4 : 1;
  const namen = (l: Array<Tag | null>) => [
    ...new Map(l.flatMap((t) => t?.anlagen ?? []).map((a) => [a.anlageId, a.anlageName])).entries(),
  ];
  // Dieselben Farben wie auf der Seite Stromerzeugung.
  const alle = namen([prognoseHeute, prognoseMorgen, ...tage]);
  const farben = pvFarben(pv.quellen, [...pv.anlagen, ...alle.map(([id]) => ({ id }))]);
  const farbe = (id: string) => farben.get(id)!;
  const zwei: [Tag | null, Tag | null] = [alt ?? tage[0], tage[1]];
  const anlagen = namen(zwei);
  return (
    <>
      <Karte
        titel="PV-Ertragsprognose"
        zusatz={
          prognoseHeute?.updatedAt || prognoseMorgen?.updatedAt
            ? `Stand ${uhr((prognoseHeute?.updatedAt ?? prognoseMorgen?.updatedAt)!)}`
            : undefined
        }
        rechts={
          <Nur ab="verwalten">
            <button type="button" className="ui-btn" disabled={busy} onClick={abrufen}>
              {busy ? "Wird abgerufen …" : "Jetzt abrufen"}
            </button>
          </Nur>
        }
        info={
          <p>
            Die Prognose stammt von forecast.solar und wird aus Standort, Größe, Ausrichtung und Neigung der Anlagen
            berechnet. Diese Daten stehen unter <a href="#/anlage">Gebäude & Anlagen</a>. Die Werte hier sind die
            unveränderten Vorhersagen, auch wenn die Anpassung an die echte Erzeugung eingeschaltet ist.
          </p>
        }
      >
        {!prognoseHeute && !prognoseMorgen ? (
          <div className="ui-leer">
            Es ist noch keine Prognose gespeichert. Trage unter <a href="#/anlage">Gebäude & Anlagen</a> den Standort
            und bei den PV-Anlagen die Modulstränge ein, dann ruft FLUX sie automatisch ab.
          </div>
        ) : (
          <>
            <Kennzahlen>
              <Kennzahl label="Heute" wert={zahlText(prognoseHeute?.kwhTotal ?? 0, 1)} einheit="kWh" />
              <Kennzahl label="Heute noch" wert={zahlText(prognoseHeute?.remainingKwh ?? 0, 1)} einheit="kWh" />
              <Kennzahl label="Morgen" wert={zahlText(prognoseMorgen?.kwhTotal ?? 0, 1)} einheit="kWh" />
            </Kennzahlen>
            <div className="ui-tabrahmen" style={{ marginTop: 8 }}>
              <table className="ui-tab">
                <thead>
                  <tr>
                    <th scope="col">in kWh</th>
                    <th scope="col">heute</th>
                    <th scope="col">noch</th>
                    <th scope="col">morgen</th>
                  </tr>
                </thead>
                <tbody>
                  {namen(kpi).map(([id, name]) => {
                    const anlage = prognoseHeute?.anlagen.find((x) => x.anlageId === id);
                    return (
                      <tr key={id}>
                        <th scope="row">
                          <Punkt farbe={farbe(id)} />
                          {name}
                        </th>
                        <td>{zahlText(anlage?.kwhTotal ?? 0, 1)}</td>
                        <td>
                          {zahlText(
                            (anlage?.slots ?? []).slice(slot).reduce((s, v) => s + v, 0),
                            1,
                          )}
                        </td>
                        <td>{zahlText(prognoseMorgen?.anlagen.find((x) => x.anlageId === id)?.kwhTotal ?? 0, 1)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Karte>
      <Karte
        titel="Verlauf der Prognose"
        zusatz={`${kurz(tag)} und ${kurz(plusTage(tag, 1))}`}
        rechts={<ChartDownloadButton dateiname="ertragsprognose" />}
      >
        <div className="ui-reihe" style={{ justifyContent: "space-between", marginBottom: 6 }}>
          <DateNav value={tag} onChange={setTag} max={heute} />
          <Umschalter
            label="Einheit"
            optionen={[
              { v: "kw", l: "kW" },
              { v: "kwh", l: "kWh" },
            ]}
            wert={einheit}
            onChange={(v) => setEinheit(v as "kw" | "kwh")}
          />
        </div>
        {!anlagen.length ? (
          <div className="ui-leer">Für diese Tage ist keine Prognose gespeichert.</div>
        ) : (
          <>
            <BalkenDiagramm
              anzahl={192}
              einheit={einheit === "kw" ? "kW" : "kWh"}
              nachkommastellen={einheit === "kw" ? 2 : 3}
              summe
              max={
                hoechst > 0 && !aus.size
                  ? Math.max(
                      hoechst * faktor,
                      ...Array.from(
                        { length: 192 },
                        (_, i) =>
                          anlagen.reduce(
                            (s, [id]) =>
                              s + (zwei[i < 96 ? 0 : 1]?.anlagen.find((a) => a.anlageId === id)?.slots[i % 96] ?? 0),
                            0,
                          ) * faktor,
                      ),
                    )
                  : undefined
              }
              beschreibung="Prognose je Viertelstunde über zwei Tage"
              balken={anlagen
                .filter(([id]) => !aus.has(id))
                .map(([id, label]) => ({
                  id,
                  label,
                  farbe: farbe(id),
                  werte: Array.from(
                    { length: 192 },
                    (_, i) =>
                      (zwei[i < 96 ? 0 : 1]?.anlagen.find((a) => a.anlageId === id)?.slots[i % 96] ?? 0) * faktor,
                  ),
                }))}
              xTicks={[0, 48, 96, 144].map((i) => ({ i, l: i % 96 ? "12 Uhr" : kurz(i ? plusTage(tag, 1) : tag) }))}
              titel={(i) =>
                `${kurz(i < 96 ? tag : plusTage(tag, 1))} ${String(Math.floor((i % 96) / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`
              }
            />
            <Legende
              aus={aus}
              onToggle={toggle}
              eintraege={anlagen.map(([id, label]) => ({ id, label, farbe: farbe(id) }))}
            />
          </>
        )}
        {staende.length > 1 && idx >= 0 && (
          <label className="pv-stand">
            <span>
              Prognose vom {kurz(tag)}, Stand {uhr(staende[idx])} Uhr{idx === staende.length - 1 ? ", der neueste" : ""}
            </span>
            <input
              type="range"
              min={0}
              max={staende.length - 1}
              value={idx}
              onChange={(e) => setIdx(Number(e.target.value))}
            />
          </label>
        )}
      </Karte>
      <Nur ab="verwalten">
        <Karte titel="Abruf und Anpassung">
          {skal && (
            <Haken
              aktiv={skal.aktiv}
              label={
                <>
                  Prognose an die echte Erzeugung anpassen
                  {skal.vorhanden && ` (zurzeit ${skal.prozent >= 0 ? "+" : "−"}${Math.abs(skal.prozent)} %)`}
                  <span className="ui-neben" style={{ display: "block" }}>
                    FLUX vergleicht Vorhersage und Messung seit gestern und korrigiert damit den Rest des Tages, auf der
                    Übersicht und oben auf dieser Seite.
                  </span>
                </>
              }
              onChange={async (aktiv) => {
                const r = await sende("api/pvanlagen/prognose/skalierung/einstellung", { aktiv });
                if (r.ok) setSkal({ ...skal, aktiv });
                melde(
                  r.ok
                    ? { ok: true, text: `Anpassung ${aktiv ? "eingeschaltet" : "ausgeschaltet"}.` }
                    : { ok: false, text: `Nicht gespeichert: ${r.error}` },
                );
              }}
            />
          )}
          {minuten != null && (
            <AbrufTakt
              minuten={minuten}
              onSetze={async (v) => {
                const r = await sende("api/energySettings", { prognoseIntervalMin: v });
                if (r.ok) setMinuten(v);
                melde(
                  r.ok
                    ? { ok: true, text: `Die Prognose wird jetzt alle ${v} Minuten abgerufen.` }
                    : { ok: false, text: `Nicht gespeichert: ${r.error}` },
                );
              }}
            />
          )}
        </Karte>
      </Nur>
    </>
  );
}

function AbrufTakt({ minuten, onSetze }: { minuten: number; onSetze: (v: number) => void }) {
  const [eingabe, setEingabe] = useState<number>(minuten);
  const setze = useCallback((n: number | "") => {
    if (n !== "") setEingabe(n);
  }, []);
  useEffect(() => setEingabe(minuten), [minuten]);
  return (
    <div className="ui-reihe" style={{ alignItems: "end", marginTop: 8 }}>
      <div style={{ flex: "0 1 240px" }}>
        <Formular>
          <ZahlFeld
            breit
            label="Prognose abrufen alle"
            einheit="Minuten"
            min={15}
            max={1440}
            wert={eingabe}
            onChange={setze}
          />
        </Formular>
      </div>
      {eingabe !== minuten && (
        <button type="button" className="ui-btn haupt" onClick={() => onSetze(eingabe)}>
          Übernehmen
        </button>
      )}
      <span className="ui-neben" style={{ flex: "1 1 200px" }}>
        üblich sind 90, der kostenlose Dienst begrenzt die Zahl der Abrufe
      </span>
    </div>
  );
}
