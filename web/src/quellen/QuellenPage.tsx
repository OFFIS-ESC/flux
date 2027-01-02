// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Quellen“: Liste der Quellen, Anlegen, Ändern und Löschen.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { effectiveIcon } from "../ui/iconDefaults";
import { QuellenDetail } from "./QuellenDetail";
import { ARTEN, type Anlage } from "../../../server/src/gemeinsam/anlage/modell";
import {
  ABSCHNITTE,
  abschnitt,
  brauchtGeraet,
  hauptVerbindung,
  neueArten,
  nurSchalter,
  passtZu,
  teilVon,
  verknuepfeAlle,
} from "../anlage/messstellen";
import { UEBERGABE } from "../anlage/AnlageMesswerte";
import { anbindung, freieAnbindung, netzKonflikt, neueQuelle, rolle, type Quelle } from "./quellenModell";
import { Hinweisbox, Karte, Klappzeile, Meldung, Seite, type Rueckmeldung } from "../ui/Bausteine";
import { SpeicherLeiste } from "../ui/entwurf";
import { SYSTEMNAME } from "../../../server/src/gemeinsam/systeme/ausdruck";
import { SystemQuellen } from "../systeme/SystemQuellen";
import type { SourceStatus } from "../types";
import type { Erklaerung } from "../ui/Fehlerhinweis";
import { Haken } from "../ui/Formular";
import { AnlageHinweis, AnlageZuerst } from "../anlage/anlageStand";
import { sende } from "../rahmen/server";

const WEGE: Record<string, string> = {
  mqtt: "MQTT",
  udp: "UDP",
  modbus: "Modbus",
  heishamon: "HeishaMon",
  "heishamon-mqtt": "HeishaMon über MQTT",
  ...SYSTEMNAME,
};

const INFO: Partial<Record<(typeof ABSCHNITTE)[number], string>> = {
  "Keinem Gerät zugeordnet":
    "Diese Quellen stehen noch bei keinem Gerät deiner Anlage. In die Bilanz gehen sie nach ihrer Rolle trotzdem ein. Klappe eine auf und wähle unter „Gehört zu“ das Gerät, oder trage dort ein neues ein.",
  "Gehört nicht zur Anlage":
    "Bei diesen Quellen hast du festgelegt, dass sie zu keinem Gerät der Anlage gehören. Ändern lässt sich das unter „Gehört zu“.",
};

const hole = async (u: string) => {
  const r = await fetch(u);
  if (!r.ok) throw new Error();
  return r.json();
};

// Suchfeld und Auswahl der Gruppe.
function Suche({
  quellen,
  suche,
  setSuche,
  gruppe,
  setGruppe,
  ort,
}: {
  quellen: Quelle[];
  suche: string;
  setSuche: React.Dispatch<React.SetStateAction<string>>;
  gruppe: string;
  setGruppe: React.Dispatch<React.SetStateAction<string>>;
  ort: (s: Quelle) => (typeof ABSCHNITTE)[number];
}) {
  return (
    <Karte>
      <div className="ui-reihe">
        <input
          type="search"
          className="ui-eingabe"
          style={{ flex: "2 1 200px" }}
          aria-label="Quelle suchen"
          placeholder={`${quellen.length} Quellen durchsuchen`}
          value={suche}
          onChange={(e) => setSuche(e.target.value)}
        />
        <select
          className="ui-auswahl"
          style={{ flex: "1 1 170px" }}
          aria-label="Bereich"
          value={gruppe}
          onChange={(e) => setGruppe(e.target.value)}
        >
          <option value="">Alle Bereiche</option>
          {ABSCHNITTE.filter((g) => quellen.some((s) => ort(s) === g)).map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
      </div>
    </Karte>
  );
}

// Erklärung zu jeder Quelle, die gerade nicht antwortet.
function useStoerungen() {
  // Was mit einer Quelle gerade nicht stimmt, steht gleich bei ihr und nicht nur unter Status.
  const [stoer, setStoer] = useState<Record<string, Erklaerung>>({});

  useEffect(() => {
    const ladeWerte = () =>
      fetch("api/state")
        .then((r) => r.json())
        .then((daten) =>
          setStoer(
            Object.fromEntries(
              (daten.sources ?? [])
                .filter(
                  (x: SourceStatus) =>
                    x.fehler &&
                    x.enabled &&
                    !x.ausgeschaltet &&
                    (x.lastSuccess == null || Date.now() - x.lastSuccess > x.intervalSec * 4000),
                )
                .map((x: SourceStatus) => [x.key, x.fehler]),
            ),
          ),
        )
        .catch(() => {});

    void ladeWerte();
    const wecker = setInterval(ladeWerte, 10_000);
    return () => clearInterval(wecker);
  }, []);

  return stoer;
}

// Was quellenSpeichern braucht.
interface QuellenSpeichernAngaben {
  offen: boolean;
  stand: Quelle[] | null;
  konflikt: string | null;
  setMeldung: React.Dispatch<React.SetStateAction<Rueckmeldung | null>>;
  setBusy: React.Dispatch<React.SetStateAction<boolean>>;
  entwurf: Quelle[] | null;
  zuord: Record<string, string>;
  quellen: Quelle[];
  setStand: React.Dispatch<React.SetStateAction<Quelle[] | null>>;
  setEntwurf: React.Dispatch<React.SetStateAction<Quelle[] | null>>;
  setZuord: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  ladeAnlage: () => Promise<void>;
  raeume: string[] | null;
  setRaeume: React.Dispatch<React.SetStateAction<string[] | null>>;
  setNeu: React.Dispatch<React.SetStateAction<string>>;
  lade: () => Promise<void>;
}

// Prüft und speichert die Quellen, danach ihre Zuordnung zu den Geräten der Anlage.
function quellenSpeichern({
  offen,
  stand,
  konflikt,
  setMeldung,
  setBusy,
  entwurf,
  zuord,
  quellen,
  setStand,
  setEntwurf,
  setZuord,
  ladeAnlage,
  raeume,
  setRaeume,
  setNeu,
  lade,
}: QuellenSpeichernAngaben) {
  const speichern = async () => {
    if (!offen || !stand) return;
    if (konflikt) {
      return setMeldung({
        ok: false,
        text: "Nicht gespeichert. Bitte zuerst den Hinweis zu den Netz-Quellen oben auf der Seite beheben.",
      });
    }

    setBusy(true);
    try {
      const jetzt = await hole("api/sources");
      if (
        JSON.stringify(jetzt) !== JSON.stringify(stand) &&
        !window.confirm(
          "Die Quellen wurden inzwischen an anderer Stelle geändert. Trotzdem speichern und diese Änderungen überschreiben?",
        )
      ) {
        setBusy(false);
        return;
      }
    } catch {
      setMeldung({ ok: false, text: "Nicht gespeichert: FLUX ist nicht erreichbar." });
      setBusy(false);
      return;
    }

    const ergebnis = entwurf ? await sende("api/sources", { sources: entwurf }) : { ok: true };
    if (ergebnis.ok && Object.keys(zuord).length) {
      const vorhanden = new Set(quellen.map((s) => s.id));
      const zuordnungen = Object.fromEntries(Object.entries(zuord).filter(([q]) => vorhanden.has(q)));
      const ergebnisAnlage = await hole("api/anlage")
        .then((j) => sende("api/anlage", { anlage: verknuepfeAlle(j.anlage, zuordnungen) }))
        .catch(() => ({ ok: false }));

      if (!ergebnisAnlage.ok) {
        if (entwurf) {
          setStand(entwurf);
          setEntwurf(null);
        }
        setMeldung({
          ok: false,
          text: "Die Quellen sind gespeichert, die Zuordnung zu den Geräten noch nicht. Bitte noch einmal speichern.",
        });
        setBusy(false);
        return;
      }

      setZuord({});
      void ladeAnlage();
    }

    if (ergebnis.ok) {
      const neueRaeume =
        raeume && entwurf
          ? [...new Set(entwurf.map((s) => s.room?.trim()).filter((x): x is string => !!x && !raeume.includes(x)))]
          : [];
      if (raeume && neueRaeume.length) {
        const alle = [...raeume, ...neueRaeume];
        if ((await sende("api/rooms", { rooms: alle })).ok) setRaeume(alle);
      }
      if (entwurf) setStand(entwurf);
      setEntwurf(null);
      setNeu("");
      void lade();
    }

    setMeldung(
      ergebnis.ok
        ? { ok: true, text: "Gespeichert." }
        : { ok: false, text: `Nicht gespeichert: ${"error" in ergebnis ? ergebnis.error : ""}` },
    );

    setBusy(false);
  };

  return { speichern };
}

export function QuellenPage() {
  const [stand, setStand] = useState<Quelle[] | null>(null); // zuletzt gespeichert
  const [entwurf, setEntwurf] = useState<Quelle[] | null>(null); // null = nichts geändert
  const [fehler, setFehler] = useState(false);
  const [raeume, setRaeume] = useState<string[] | null>(null);
  const [profile, setProfile] = useState<string[]>([]);
  const [suche, setSuche] = useState("");
  const [gruppe, setGruppe] = useState("");
  const [neu, setNeu] = useState("");
  const [busy, setBusy] = useState(false);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);

  const stoer = useStoerungen();

  // Schlägt das Laden fehl, bleibt die Seite gesperrt: Sonst würde Speichern alle
  // Quellen durch eine leere Liste ersetzen.
  const lade = useCallback(async () => {
    setFehler(false);
    try {
      const l = await hole("api/sources");
      if (!Array.isArray(l)) throw new Error();
      setStand(l);
    } catch {
      setFehler(true);
    }
  }, []);

  useEffect(() => {
    void lade();
    hole("api/rooms")
      .then((l) => setRaeume(Array.isArray(l) ? l : null))
      .catch(() => {});
    hole("api/profiles")
      .then((d) => setProfile((d.profiles ?? []).map((p: any) => p.name)))
      .catch(() => {});
  }, [lade]);

  const quellen = entwurf ?? stand ?? [];
  // Neue Installation: erst die Anlage, dann die Quellen.
  const [erfasst, setErfasst] = useState(true);
  const zuerst = !!stand && !stand.length && !erfasst;
  const [anlage, setAnlage] = useState<Anlage | null>(null);
  const [zuord, setZuord] = useState<Record<string, string>>({});
  const offen = !!entwurf || Object.keys(zuord).length > 0;
  const ladeAnlage = useCallback(
    () =>
      hole("api/anlage")
        .then((j) => {
          setErfasst(j.gespeichert !== false);
          setAnlage(j.anlage ?? null);
        })
        .catch(() => {}),
    [],
  );

  useEffect(() => {
    void ladeAnlage();
  }, [ladeAnlage]);

  // Von der Seite „Anlage“ kommt, welche Quelle gemeint ist oder für welches Gerät eine neue entsteht.
  useEffect(() => {
    if (!stand) return;
    const uebergabe = window.sessionStorage.getItem(UEBERGABE);
    if (!uebergabe) return;
    window.sessionStorage.removeItem(UEBERGABE);
    try {
      const u = JSON.parse(uebergabe);
      if (u.neu) {
        setNeu(u.neu.id);
        setEntwurf([...stand, u.neu]);
        setZuord({ [u.neu.id]: u.teil });
      } else if (u.id) {
        setNeu(u.id);
      }
    } catch {
      /* unbrauchbare Übergabe */
    }
  }, [stand]);

  const verknuepfte = anlage && offen ? verknuepfeAlle(anlage, zuord) : anlage;
  const geraet = (s: Quelle) => (verknuepfte ? teilVon(verknuepfte, s, quellen) : undefined);
  const kinder = new Map<string, Quelle[]>();
  const kind = new Set<string>();
  for (const s of quellen) {
    const h = hauptVerbindung(s, quellen);
    if (h) {
      kind.add(s.id);
      kinder.set(h.id, [...(kinder.get(h.id) ?? []), s]);
    }
  }

  const ort = (s: Quelle): (typeof ABSCHNITTE)[number] => {
    const t = geraet(s);
    const h = hauptVerbindung(s, quellen);
    return h ? ort(h) : abschnitt(s, t && ARTEN[t.art].bereich, verknuepfte?.verworfen.includes(s.id));
  };

  const setze = (id: string, p: Partial<Quelle>) => {
    setEntwurf((e) => (e ?? stand ?? []).map((s) => (s.id === id ? { ...s, ...p } : s)));
  };
  const anlegen = () => {
    const s = neueQuelle();
    setSuche("");
    setGruppe("");
    setNeu(s.id);
    setEntwurf([...quellen, s]);
  };

  const loeschen = (quelle: Quelle) => {
    const nutzer = quellen.filter(
      (q) =>
        q.id !== quelle.id &&
        (q.powerSourceId === quelle.id ||
          q.dcLinkedPv === quelle.id ||
          q.dcLinkedBatteryOut === quelle.id ||
          q.dcLinkedCharger === quelle.id ||
          (q.powerCorrections ?? []).some((k) => k.sourceId === quelle.id)),
    );

    if (
      window.confirm(
        `„${quelle.label}“ löschen?${nutzer.length ? ` Sie wird noch verwendet von: ${nutzer.map((q) => q.label).join(", ")}.` : ""}`,
      )
    ) {
      setEntwurf(quellen.filter((q) => q.id !== quelle.id));
    }
  };

  const konflikt = netzKonflikt(quellen);
  const { speichern } = quellenSpeichern({
    offen,
    stand,
    konflikt,
    setMeldung,
    setBusy,
    entwurf,
    zuord,
    quellen,
    setStand,
    setEntwurf,
    setZuord,
    ladeAnlage,
    raeume,
    setRaeume,
    setNeu,
    lade,
  });

  const suchtext = suche.trim().toLowerCase();
  const trifft = (s: Quelle) =>
    (!gruppe || ort(s) === gruppe) &&
    (!suchtext ||
      `${s.label} ${rolle(s.role).l} ${geraet(s)?.name ?? ""} ${s.room ?? ""} ${s.id} ${s.url ?? ""}`
        .toLowerCase()
        .includes(suchtext));

  // Beim Umbenennen darf die Zeile nicht aus der gefilterten Liste verschwinden.
  const passt = (s: Quelle) => {
    const alt = stand?.find((x) => x.id === s.id);
    return s.id === neu || trifft(s) || (!!alt && trifft(alt));
  };
  const enthaelt = (s: Quelle, id: string): boolean =>
    !!id && (kinder.get(s.id) ?? []).some((x) => x.id === id || enthaelt(x, id));
  const zeigt = (s: Quelle): boolean => passt(s) || (kinder.get(s.id) ?? []).some(zeigt);
  const raumliste = [
    ...new Set([...(raeume ?? []), ...quellen.map((s) => s.room?.trim()).filter((r): r is string => !!r)]),
  ];
  const zeile = (quelle: Quelle): ReactNode => (
    <Klappzeile
      key={quelle.id === neu ? `${quelle.id}!` : quelle.id}
      auf={quelle.id === neu ? "hin" : enthaelt(quelle, neu)}
      ruht={!quelle.enabled}
      punkt={quelle.enabled && stoer[quelle.id] ? "#c62f26" : undefined}
      icon={effectiveIcon({ icon: quelle.icon, deviceType: quelle.deviceType, role: quelle.role })}
      name={quelle.label || "ohne Namen"}
      neben={[
        geraet(quelle) && geraet(quelle)!.name !== quelle.label && `für ${geraet(quelle)!.name}`,
        ((r) => r !== geraet(quelle)?.name && r)(
          quelle.deviceType === "heatpump"
            ? "Wärmepumpe"
            : nurSchalter(quelle)
              ? "schaltet nur, misst nichts"
              : rolle(quelle.role).l,
        ),
        quelle.room,
        freieAnbindung(quelle) && WEGE[anbindung(quelle)],
        (kinder.get(quelle.id) ?? []).length > 0 &&
          `dazu ${kinder
            .get(quelle.id)!
            .map((x) => x.label)
            .join(", ")}`,
        !quelle.enabled && "nicht aktiv",
        quelle.enabled && stoer[quelle.id] && "liefert keine Werte",
      ]
        .filter(Boolean)
        .join(", ")}
    >
      {verknuepfte && brauchtGeraet(quelle) && !kind.has(quelle.id) && (
        <div className="ui-reihe">
          <label htmlFor={`gz-${quelle.id}`}>Gehört zu</label>
          <select
            id={`gz-${quelle.id}`}
            className="ui-auswahl"
            value={verknuepfte.teile.find((t) => t.quellen?.includes(quelle.id))?.id ?? ""}
            onChange={(e) => {
              setNeu(quelle.id);
              setZuord({ ...zuord, [quelle.id]: e.target.value });
            }}
          >
            <option value="">keinem Gerät</option>
            {verknuepfte.teile
              .filter((t) => passtZu(t, quelle) || t.quellen?.includes(quelle.id))
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            {!geraet(quelle) && (
              <optgroup label="Neues Gerät eintragen">
                {neueArten(quelle).map((art) => (
                  <option key={art} value={`neu:${art}:${quelle.label || ARTEN[art].l}`}>
                    {ARTEN[art].l}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <a className="ui-btn" href="#/anlage">
            Zur Anlage
          </a>
        </div>
      )}
      <Haken aktiv={quelle.enabled} label="Quelle ist aktiv" onChange={(enabled) => setze(quelle.id, { enabled })} />
      <QuellenDetail
        fehler={quelle.enabled && !entwurf ? stoer[quelle.id] : undefined}
        quelle={quelle}
        set={(p) => {
          if (p.role) setNeu(quelle.id);
          setze(quelle.id, p);
        }}
        alle={quellen}
        raeume={raumliste}
        profile={profile}
        geaendert={!!entwurf}
        onWeg={() => loeschen(quelle)}
      />
      {kinder.has(quelle.id) && (
        <>
          <h4 className="ui-zwischentitel">Weitere Quellen dieses Geräts</h4>
          {kinder.get(quelle.id)!.map(zeile)}
        </>
      )}
    </Klappzeile>
  );

  return (
    <Seite
      titel="Quellen"
      aktionen={
        <>
          <button type="button" className="ui-btn haupt" disabled={!stand || zuerst} onClick={anlegen}>
            Neue Quelle
          </button>
        </>
      }
      info={
        <>
          <p>
            Hier steht die Technik hinter den Messwerten: Adressen, Zugänge und Abfrageintervalle. Welche Werte zu
            welchem Gerät gehören, siehst du unter <a href="#/anlage">Gebäude & Anlagen</a>. Dort legst du neue Quellen
            am einfachsten an.
          </p>
          <p>
            Tippe auf eine Quelle, um sie zu bearbeiten. Mit „Quelle testen“ prüfst du Adresse und Felder schon vor dem
            Speichern.
          </p>
        </>
      }
    >
      {fehler && (
        <Hinweisbox art="fehler">
          Die Quellen konnten nicht geladen werden.{" "}
          <button type="button" className="ui-btn" onClick={lade}>
            Erneut versuchen
          </button>
        </Hinweisbox>
      )}
      {zuerst ? <AnlageZuerst>{null}</AnlageZuerst> : !offen && <AnlageHinweis />}
      {konflikt && <Hinweisbox art="fehler">{konflikt}</Hinweisbox>}
      {stand && (
        <SystemQuellen
          zuerst={zuerst}
          vorhanden={quellen}
          offen={offen}
          melde={setMeldung}
          onNeu={lade}
          onWahl={(q) => {
            const s = { ...neueQuelle(), ...q } as Quelle;
            setSuche("");
            setGruppe("");
            setNeu(s.id);
            setEntwurf([...quellen, s]);
          }}
        />
      )}
      {!stand ? (
        !fehler && (
          <Karte>
            <div className="ui-leer">Quellen werden geladen …</div>
          </Karte>
        )
      ) : (
        <>
          <Suche quellen={quellen} suche={suche} setSuche={setSuche} gruppe={gruppe} setGruppe={setGruppe} ort={ort} />
          {ABSCHNITTE.map((g) => {
            const z = quellen.filter((s) => !kind.has(s.id) && ort(s) === g && zeigt(s));
            return (
              z.length > 0 && (
                <Karte key={g} titel={g} zusatz={`${z.length}`} info={INFO[g] && <p>{INFO[g]}</p>}>
                  {z.map(zeile)}
                </Karte>
              )
            );
          })}
          {!quellen.some(passt) && !zuerst && (
            <Karte>
              <div className="ui-leer">
                {quellen.length ? (
                  "Keine Quelle passt zur Suche."
                ) : (
                  <>
                    Es ist noch keine Quelle angelegt. <a href="#/einrichtung">Mit den Ersten Schritten beginnen</a>
                  </>
                )}
              </div>
            </Karte>
          )}
        </>
      )}
      <SpeicherLeiste
        offen={offen}
        busy={busy}
        onSpeichern={speichern}
        onVerwerfen={() => {
          setEntwurf(null);
          setZuord({});
          setNeu("");
        }}
      />
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
