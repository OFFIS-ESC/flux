// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Quellen“: Liste der Quellen, Anlegen, Ändern und Löschen.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { effectiveIcon } from "./iconDefaults";
import { QuellenDetail } from "./QuellenDetail";
import { ARTEN, type Anlage } from "./anlage/modell";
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
} from "./anlage/messstellen";
import { UEBERGABE } from "./AnlageMesswerte";
import { anbindung, freieAnbindung, netzKonflikt, neueQuelle, rolle, type Quelle } from "./quellenModell";
import { Hinweisbox, Karte, Klappzeile, Meldung, Seite, type Rueckmeldung } from "./ui/Bausteine";
import { SpeicherLeiste } from "./ui/entwurf";
import { SYSTEMNAME } from "./systeme/ausdruck";
import { SystemQuellen } from "./systeme/SystemQuellen";
import type { SourceStatus } from "./types";
import type { Erklaerung } from "./ui/Fehlerhinweis";
import { Haken } from "./ui/Formular";
import { AnlageHinweis, AnlageZuerst } from "./anlageStand";
import { sende } from "./wpSteuerung";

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
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  // Was mit einer Quelle gerade nicht stimmt, steht gleich bei ihr und nicht nur unter Status.
  const [stoer, setStoer] = useState<Record<string, Erklaerung>>({});
  useEffect(() => {
    const w = () =>
      fetch("api/state")
        .then((r) => r.json())
        .then((j) =>
          setStoer(
            Object.fromEntries(
              (j.sources ?? [])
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

    w();
    const t = setInterval(w, 10_000);
    return () => clearInterval(t);
  }, []);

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
    lade();
    hole("api/rooms")
      .then((l) => setRaeume(Array.isArray(l) ? l : null))
      .catch(() => {});
    hole("api/profiles")
      .then((d) => setProfile((d.profiles ?? []).map((p: any) => p.name)))
      .catch(() => {});
  }, [lade]);

  const l = entwurf ?? stand ?? [];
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
    const x = window.sessionStorage.getItem(UEBERGABE);
    if (!x) return;
    window.sessionStorage.removeItem(UEBERGABE);
    try {
      const u = JSON.parse(x);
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

  const a = anlage && offen ? verknuepfeAlle(anlage, zuord) : anlage;
  const geraet = (s: Quelle) => (a ? teilVon(a, s, l) : undefined);
  const kinder = new Map<string, Quelle[]>();
  const kind = new Set<string>();
  for (const s of l) {
    const h = hauptVerbindung(s, l);
    if (h) {
      kind.add(s.id);
      kinder.set(h.id, [...(kinder.get(h.id) ?? []), s]);
    }
  }

  const ort = (s: Quelle): (typeof ABSCHNITTE)[number] => {
    const t = geraet(s);
    const h = hauptVerbindung(s, l);
    return h ? ort(h) : abschnitt(s, t && ARTEN[t.art].bereich, a?.verworfen.includes(s.id));
  };

  const setze = (id: string, p: Partial<Quelle>) => {
    setEntwurf((e) => (e ?? stand ?? []).map((s) => (s.id === id ? { ...s, ...p } : s)));
  };
  const anlegen = () => {
    const s = neueQuelle();
    setSuche("");
    setGruppe("");
    setNeu(s.id);
    setEntwurf([...l, s]);
  };

  const loeschen = (s: Quelle) => {
    const nutzer = l.filter(
      (q) =>
        q.id !== s.id &&
        (q.powerSourceId === s.id ||
          q.dcLinkedPv === s.id ||
          q.dcLinkedBatteryOut === s.id ||
          q.dcLinkedCharger === s.id ||
          (q.powerCorrections ?? []).some((k) => k.sourceId === s.id)),
    );

    if (
      window.confirm(
        `„${s.label}“ löschen?${nutzer.length ? ` Sie wird noch verwendet von: ${nutzer.map((q) => q.label).join(", ")}.` : ""}`,
      )
    ) {
      setEntwurf(l.filter((q) => q.id !== s.id));
    }
  };

  const konflikt = netzKonflikt(l);
  const speichern = async () => {
    if (!offen || !stand) return;
    if (konflikt) {
      return setM({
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
      setM({ ok: false, text: "Nicht gespeichert: FLUX ist nicht erreichbar." });
      setBusy(false);
      return;
    }

    const r = entwurf ? await sende("api/sources", { sources: entwurf }) : { ok: true };
    if (r.ok && Object.keys(zuord).length) {
      const da = new Set(l.map((s) => s.id));
      const z = Object.fromEntries(Object.entries(zuord).filter(([q]) => da.has(q)));
      const n = await hole("api/anlage")
        .then((j) => sende("api/anlage", { anlage: verknuepfeAlle(j.anlage, z) }))
        .catch(() => ({ ok: false }));

      if (!n.ok) {
        if (entwurf) {
          setStand(entwurf);
          setEntwurf(null);
        }
        setM({
          ok: false,
          text: "Die Quellen sind gespeichert, die Zuordnung zu den Geräten noch nicht. Bitte noch einmal speichern.",
        });
        setBusy(false);
        return;
      }

      setZuord({});
      void ladeAnlage();
    }

    if (r.ok) {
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
      lade();
    }

    setM(
      r.ok
        ? { ok: true, text: "Gespeichert." }
        : { ok: false, text: `Nicht gespeichert: ${"error" in r ? r.error : ""}` },
    );

    setBusy(false);
  };

  const q = suche.trim().toLowerCase();
  const trifft = (s: Quelle) =>
    (!gruppe || ort(s) === gruppe) &&
    (!q ||
      `${s.label} ${rolle(s.role).l} ${geraet(s)?.name ?? ""} ${s.room ?? ""} ${s.id} ${s.url ?? ""}`
        .toLowerCase()
        .includes(q));

  // Beim Umbenennen darf die Zeile nicht aus der gefilterten Liste verschwinden.
  const passt = (s: Quelle) => {
    const alt = stand?.find((x) => x.id === s.id);
    return s.id === neu || trifft(s) || (!!alt && trifft(alt));
  };
  const enthaelt = (s: Quelle, id: string): boolean =>
    !!id && (kinder.get(s.id) ?? []).some((x) => x.id === id || enthaelt(x, id));
  const zeigt = (s: Quelle): boolean => passt(s) || (kinder.get(s.id) ?? []).some(zeigt);
  const raumliste = [...new Set([...(raeume ?? []), ...l.map((s) => s.room?.trim()).filter((r): r is string => !!r)])];
  const zeile = (s: Quelle): ReactNode => (
    <Klappzeile
      key={s.id === neu ? `${s.id}!` : s.id}
      auf={s.id === neu ? "hin" : enthaelt(s, neu)}
      ruht={!s.enabled}
      punkt={s.enabled && stoer[s.id] ? "#c62f26" : undefined}
      icon={effectiveIcon({ icon: s.icon, deviceType: s.deviceType, role: s.role })}
      name={s.label || "ohne Namen"}
      neben={[
        geraet(s) && geraet(s)!.name !== s.label && `für ${geraet(s)!.name}`,
        ((r) => r !== geraet(s)?.name && r)(
          s.deviceType === "heatpump" ? "Wärmepumpe" : nurSchalter(s) ? "schaltet nur, misst nichts" : rolle(s.role).l,
        ),
        s.room,
        freieAnbindung(s) && WEGE[anbindung(s)],
        (kinder.get(s.id) ?? []).length > 0 &&
          `dazu ${kinder
            .get(s.id)!
            .map((x) => x.label)
            .join(", ")}`,
        !s.enabled && "nicht aktiv",
        s.enabled && stoer[s.id] && "liefert keine Werte",
      ]
        .filter(Boolean)
        .join(", ")}
    >
      {a && brauchtGeraet(s) && !kind.has(s.id) && (
        <div className="ui-reihe">
          <label htmlFor={`gz-${s.id}`}>Gehört zu</label>
          <select
            id={`gz-${s.id}`}
            className="ui-auswahl"
            value={a.teile.find((t) => t.quellen?.includes(s.id))?.id ?? ""}
            onChange={(e) => {
              setNeu(s.id);
              setZuord({ ...zuord, [s.id]: e.target.value });
            }}
          >
            <option value="">keinem Gerät</option>
            {a.teile
              .filter((t) => passtZu(t, s) || t.quellen?.includes(s.id))
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            {!geraet(s) && (
              <optgroup label="Neues Gerät eintragen">
                {neueArten(s).map((art) => (
                  <option key={art} value={`neu:${art}:${s.label || ARTEN[art].l}`}>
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
      <Haken an={s.enabled} label="Quelle ist aktiv" onChange={(enabled) => setze(s.id, { enabled })} />
      <QuellenDetail
        fehler={s.enabled && !entwurf ? stoer[s.id] : undefined}
        s={s}
        set={(p) => {
          if (p.role) setNeu(s.id);
          setze(s.id, p);
        }}
        alle={l}
        raeume={raumliste}
        profile={profile}
        geaendert={!!entwurf}
        onWeg={() => loeschen(s)}
      />
      {kinder.has(s.id) && (
        <>
          <h4 className="ui-zwischentitel">Weitere Quellen dieses Geräts</h4>
          {kinder.get(s.id)!.map(zeile)}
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
          vorhanden={l}
          offen={offen}
          melde={setM}
          onNeu={lade}
          onWahl={(q) => {
            const s = { ...neueQuelle(), ...q } as Quelle;
            setSuche("");
            setGruppe("");
            setNeu(s.id);
            setEntwurf([...l, s]);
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
          <Karte>
            <div className="ui-reihe">
              <input
                type="search"
                className="ui-eingabe"
                style={{ flex: "2 1 200px" }}
                aria-label="Quelle suchen"
                placeholder={`${l.length} Quellen durchsuchen`}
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
                {ABSCHNITTE.filter((g) => l.some((s) => ort(s) === g)).map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
          </Karte>
          {ABSCHNITTE.map((g) => {
            const z = l.filter((s) => !kind.has(s.id) && ort(s) === g && zeigt(s));
            return (
              z.length > 0 && (
                <Karte key={g} titel={g} zusatz={`${z.length}`} info={INFO[g] && <p>{INFO[g]}</p>}>
                  {z.map(zeile)}
                </Karte>
              )
            );
          })}
          {!l.some(passt) && !zuerst && (
            <Karte>
              <div className="ui-leer">
                {l.length ? (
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
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
