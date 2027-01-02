// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gemeinsame Bearbeitung von Tarifen, die je Zeitraum gelten (Strom, Wasser, Gas, Fernwärme).
// Jede Seite lädt und speichert nur ihre eigenen Blöcke.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ZeitraumWahl, giltAm, sortiert, type Zeitraum } from "../ui/KostenZeitraum";
import { Hinweisbox, Karte, Meldung, Seite, type Rueckmeldung } from "../ui/Bausteine";
import { SpeicherLeiste } from "../ui/entwurf";
import { ZahlFeld } from "../ui/Formular";
import { isoLokal } from "../ui/zeitraum";
import { sende } from "../rahmen/server";

export type Block = "stromtarif" | "modul1" | "modul3" | "wasser" | "gas" | "fernwaerme";
export type Zeiten = Record<Block, Zeitraum[]>;

const NAME: Record<Block, string> = {
  stromtarif: "Stromtarif",
  modul1: "Modul 1",
  modul3: "Netzentgelte",
  wasser: "Wassertarif",
  gas: "Gasvertrag",
  fernwaerme: "Fernwärmevertrag",
};

// Rechenfehler der Kommazahlen beseitigen, etwa bei der Umrechnung von Cent in Euro.
export const rund = (v: number) => Math.round(v * 1e6) / 1e6;
const nackt = (l: Zeitraum[]) => sortiert(l).map(({ gueltigAb, werte }) => ({ gueltigAb, werte }));

async function ladeZeiten(bloecke: readonly Block[]): Promise<Zeiten> {
  const geladene = await Promise.all(
    bloecke.map(async (b) => {
      const r = await fetch(`api/perioden/${b}`);
      const j = await r.json();
      if (!r.ok || !Array.isArray(j) || !j.length) throw new Error();
      return [b, j.map((z: any, i: number) => ({ id: `${b}${i}`, gueltigAb: z.gueltigAb, werte: z.werte }))];
    }),
  );

  return Object.fromEntries(geladene) as Zeiten;
}

function pruefe(bloecke: readonly Block[], zeiten: Zeiten): string | null {
  for (const b of bloecke) {
    if (zeiten[b].some((x) => !/^20\d\d-/.test(x.gueltigAb))) {
      return `${NAME[b]}: Bei einem Zeitraum fehlt ein gültiges Datum.`;
    }
    if (new Set(zeiten[b].map((x) => x.gueltigAb)).size < zeiten[b].length) {
      return `${NAME[b]}: Zwei Zeiträume beginnen am selben Tag.`;
    }
  }

  return null;
}

// `Z` sind weitere Einstellungen der Seite, die keine Zeiträume haben.
export function useTarif<Z extends object = never>(
  titel: string,
  bloecke: readonly Block[],
  pruefeMehr?: (z: Zeiten) => string | null,
) {
  const [stand, setStand] = useState<Zeiten | null>(null);
  const [entwurf, setEntwurf] = useState<{ zeiten: Zeiten; zusatz: Z | null } | null>(null);
  const [wahl, setWahl] = useState<Partial<Record<Block, string>>>({});
  const [fehler, setFehler] = useState(false);
  const [busy, setBusy] = useState(false);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const lade = async () => {
    setFehler(false);
    try {
      setStand(await ladeZeiten(bloecke));
      setWahl({});
    } catch {
      setFehler(true);
    }
  };

  useEffect(() => {
    void lade();
    // oxlint-disable-next-line react/exhaustive-deps -- nur beim Öffnen
  }, []);

  if (!stand) {
    return {
      bereit: false as const,
      laden: (
        <Seite titel={titel}>
          {fehler ? (
            <Hinweisbox art="fehler">
              Die Tarifdaten konnten nicht geladen werden.{" "}
              <button type="button" className="ui-btn" onClick={lade}>
                Erneut versuchen
              </button>
            </Hinweisbox>
          ) : (
            <Karte>
              <div className="ui-leer">Wird geladen …</div>
            </Karte>
          )}
        </Seite>
      ),
    };
  }

  const zeiten = entwurf?.zeiten ?? stand;
  const heute = isoLokal();
  const akt = (b: Block) => zeiten[b].find((z) => z.id === wahl[b]) ?? giltAm(zeiten[b], heute)!;
  const setzeListe = (b: Block, l: Zeitraum[]) =>
    setEntwurf({ zeiten: { ...zeiten, [b]: l }, zusatz: entwurf?.zusatz ?? null });
  const setze = (b: Block, p: Record<string, unknown>) => {
    const a = akt(b);
    setzeListe(
      b,
      zeiten[b].map((z) => (z.id === a.id ? { ...z, werte: { ...z.werte, ...p } } : z)),
    );
  };

  const zeitraum = (b: Block): ReactNode => (
    <ZeitraumWahl
      liste={zeiten[b]}
      wahl={akt(b).id}
      onWahl={(id) => setWahl((w) => ({ ...w, [b]: id }))}
      onChange={(l) => setzeListe(b, l)}
    />
  );

  const zahl = (
    block: Block,
    feldname: string,
    label: string,
    einheit: string,
    extra: { hinweis?: string; faktor?: number } = {},
  ): ReactNode => {
    const faktor = extra.faktor ?? 1;
    return (
      <ZahlFeld
        key={feldname}
        label={label}
        einheit={einheit}
        min={0}
        hinweis={extra.hinweis}
        wert={rund((akt(block).werte[feldname] ?? 0) * faktor)}
        onChange={(v) => setze(block, { [feldname]: rund((v === "" ? 0 : v) / faktor) })}
      />
    );
  };

  const speichern = async () => {
    if (!entwurf) return;
    const meldungstext = pruefe(bloecke, entwurf.zeiten) ?? pruefeMehr?.(entwurf.zeiten);
    if (meldungstext) return setMeldung({ ok: false, text: meldungstext });
    setBusy(true);
    let fehltext: string | undefined;
    try {
      const jetzt = await ladeZeiten(bloecke);
      if (
        bloecke.some((b) => JSON.stringify(nackt(jetzt[b])) !== JSON.stringify(nackt(stand[b]))) &&
        !window.confirm("Die Tarifdaten wurden inzwischen an anderer Stelle geändert. Mit deinem Stand überschreiben?")
      ) {
        setBusy(false);
        return;
      }

      for (const b of bloecke) {
        if (!fehltext && JSON.stringify(nackt(entwurf.zeiten[b])) !== JSON.stringify(nackt(jetzt[b]))) {
          const r = await sende(`api/perioden/${b}`, { perioden: nackt(entwurf.zeiten[b]) });
          if (!r.ok) fehltext = r.error ?? "unbekannter Fehler";
        }
      }

      if (!fehltext && entwurf.zusatz) {
        const r = await sende("api/energySettings", entwurf.zusatz);
        if (!r.ok) fehltext = r.error ?? "unbekannter Fehler";
      }
    } catch {
      fehltext = "FLUX ist nicht erreichbar.";
    }

    if (!fehltext) {
      setStand(entwurf.zeiten);
      setEntwurf(null);
    }
    setMeldung(
      fehltext ? { ok: false, text: `Nicht vollständig gespeichert: ${fehltext}` } : { ok: true, text: "Gespeichert." },
    );
    setBusy(false);
  };

  const leiste = (
    <>
      <SpeicherLeiste
        offen={!!entwurf}
        busy={busy}
        onSpeichern={speichern}
        onVerwerfen={() => {
          setEntwurf(null);
          setWahl({});
        }}
      />
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </>
  );

  return {
    bereit: true as const,
    zeiten,
    heute,
    akt,
    setze,
    zeitraum,
    zahl,
    leiste,
    zusatz: entwurf?.zusatz ?? null,
    setzeZusatz: (zusatz: Z) => setEntwurf({ zeiten, zusatz }),
  };
}
