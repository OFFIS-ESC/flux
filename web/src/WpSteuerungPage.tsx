// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Steuerung“: alle Einstellungen der Wärmepumpe über HeishaMon.

import { SteuerHinweis } from "./ui/geraetewahl";
import { useCallback, useEffect, useState } from "react";
import { nf } from "./chartUtils";
import { HeizkurvenEditor } from "./HeizkurvenEditor";
import { Hinweisbox, Karte, Meldung, Seite, Wahlzeile, Weblinks, Zahlwahl, type Rueckmeldung } from "./ui/Bausteine";
import { EINHEITEN, name, sende, useSteuerung, wertText, type HeishaBefehl } from "./wpSteuerung";
import { darf, Nur } from "./rechte";

const zeit = (ts: string) =>
  new Date(ts).toLocaleString("de-DE", {
    day: "numeric",
    month: "numeric",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

// Kurze Erläuterungen dort, wo der Name allein nicht reicht.
const TEXTE: Record<string, string> = {
  SetZ1HeatRequestTemperature: "-5 bis 5 verschiebt die Heizkurve, ab 20 feste Vorlauftemperatur",
  SetZ1CoolRequestTemperature: "-5 bis 5 verschiebt, darüber feste Temperatur",
  SetZ2HeatRequestTemperature: "-5 bis 5 verschiebt die Heizkurve, ab 20 feste Vorlauftemperatur",
  SetZ2CoolRequestTemperature: "-5 bis 5 verschiebt, darüber feste Temperatur",
  SetForceDHW: "Betriebsart muss Warmwasser enthalten",
  SetDHWHeatDelta: "Abstand zur Zieltemperatur",
  SetMainSchedule: "Aus lassen, wenn der Fahrplan von FLUX genutzt wird",
};

export function WpSteuerungPage() {
  const { stand, fehler, laden } = useSteuerung();
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setMeldung(null), []);
  const [busy, setBusy] = useState(false);
  const [werte, setWerte] = useState<Record<string, number>>({}); // eingestellt, nicht gesendet
  const [offen, setOffen] = useState<Record<string, { v: number; t: number }>>({}); // gesendet, noch nicht bestätigt
  const [boost, setBoost] = useState<{ aktiv: boolean; zielTemp: number; wwTemp: number | null } | null>(null);
  const [boostTemp, setBoostTemp] = useState(44);
  const [profile, setProfile] = useState<Array<{ id: number; name: string; ts: string }>>([]);
  const [profilName, setProfilName] = useState("");
  const [log, setLog] = useState<Array<{
    ts: string;
    cmd: string;
    value: string;
    ok: number;
    error: string | null;
  }> | null>(null);

  const ladeBoost = useCallback(() => {
    fetch("api/heishamon/wwboost")
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) setBoost(j.state);
      })
      .catch(() => {});
  }, []);

  const ladeProfile = () =>
    fetch("api/heishamon/profiles")
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) setProfile(j.profiles ?? []);
      })
      .catch(() => {});

  const ladeLog = () =>
    fetch("api/heishamon/control/log?limit=50")
      .then((r) => r.json())
      .then((j) => setLog(j.log ?? []))
      .catch(() => setLog([]));

  useEffect(() => {
    ladeProfile();
    ladeBoost();
    const t = setInterval(ladeBoost, 30000);
    return () => clearInterval(t);
  }, [ladeBoost]);

  const frei = stand?.controlEnabled === true;
  const gesperrt = busy || !frei;
  // Eine Aktion ausführen: Knöpfe sperren, Ergebnis melden, Stand nachladen.
  const tue = async (f: () => Promise<any>, gut: (r: any) => string) => {
    setBusy(true);
    setMeldung(null);
    const r = await f();
    setMeldung(r.ok ? { ok: true, text: gut(r) } : { ok: false, text: `Nicht ausgeführt: ${r.error}` });
    setBusy(false);
    if (r.ok) {
      setTimeout(laden, 3000);
      setTimeout(laden, 9000);
    }
    return r.ok === true;
  };

  const befehl = async (c: HeishaBefehl, v: number) => {
    const ok = await tue(
      () => sende("api/heishamon/control", { befehle: [{ set: c.set, value: v }] }),
      () => `${name(c)}: ${wertText(c.set, v)} gesendet. Die Wärmepumpe übernimmt den Wert mit kurzer Verzögerung.`,
    );
    if (ok) {
      setOffen((o) => ({ ...o, [c.set]: { v, t: Date.now() } }));
      setWerte(({ [c.set]: _, ...rest }) => rest);
    }
  };

  const zeile = (c: HeishaBefehl) => {
    const ist = stand!.istWerte[c.set];
    const o = offen[c.set];
    const wartet = o && Date.now() - o.t < 60000 && (ist == null || Math.round(ist) !== o.v) ? o.v : undefined;
    const neben = wartet != null && ist != null ? "wird übernommen …" : TEXTE[c.set];
    if (c.enumValues) {
      return (
        <Wahlzeile
          key={c.set}
          label={name(c)}
          neben={neben}
          disabled={gesperrt}
          wert={wartet ?? (ist != null ? Math.round(ist) : undefined)}
          onChange={(v) => befehl(c, v)}
          optionen={c.enumValues.map((v) => ({ v, l: wertText(c.set, v) }))}
        />
      );
    }

    const e = EINHEITEN[c.set] ?? "";
    const gemeldet = wartet ?? ist;
    const wert = werte[c.set] ?? gemeldet ?? Math.max(c.min ?? 0, Math.min(c.max ?? 0, 0));
    const geaendert = werte[c.set] != null && werte[c.set] !== gemeldet;
    return (
      <Zahlwahl
        key={c.set}
        label={name(c)}
        einheit={e}
        min={c.min ?? 0}
        max={c.max ?? 100}
        wert={wert}
        disabled={gesperrt}
        onChange={(v) => setWerte((w) => ({ ...w, [c.set]: v }))}
        neben={
          geaendert
            ? gemeldet != null
              ? `bisher ${nf(gemeldet, 0)} ${e}`
              : "noch nicht gesendet"
            : gemeldet == null
              ? `${TEXTE[c.set] ? `${TEXTE[c.set]}, ` : ""}Stand unbekannt`
              : neben
        }
      >
        {geaendert && (
          <button type="button" className="ui-btn haupt" disabled={gesperrt} onClick={() => befehl(c, wert)}>
            Setzen
          </button>
        )}
      </Zahlwahl>
    );
  };

  const gruppe = (g: string) =>
    (stand?.commands ?? [])
      .filter(
        (c) =>
          c.gruppe === g &&
          c.kind !== "json" &&
          (!c.serie || c.serie === stand!.serie) &&
          (!c.nurZwei || stand!.zonen >= 2) &&
          (!c.nurVerwalter || darf("verwalten")),
      )
      .map(zeile);

  return (
    <Seite
      titel="Wärmepumpe Steuerung"
      info={
        <>
          <p>
            FLUX steuert die Wärmepumpe über HeishaMon. Hervorgehoben ist jeweils der Wert, den die Wärmepumpe selbst
            meldet. Nach einer Änderung dauert es einige Sekunden, bis sie den neuen Wert zurückmeldet.
          </p>
          <p>Schalter senden sofort. Zahlen werden erst mit „Setzen“ gesendet.</p>
        </>
      }
    >
      {!stand ? (
        <Karte>
          <div className="ui-leer">
            {fehler ? "Der Stand der Wärmepumpe konnte nicht geladen werden." : "Stand der Wärmepumpe wird geladen …"}
          </div>
        </Karte>
      ) : !stand.hatQuelle ? (
        <Karte>
          <div className="ui-leer">
            Es ist keine Wärmepumpe mit HeishaMon eingerichtet. Die Steuerung setzt eine solche Quelle voraus.
          </div>
        </Karte>
      ) : (
        <>
          <SteuerHinweis />
          {!frei && (
            <Hinweisbox>
              Die Steuerung ist nicht freigeschaltet, die Werte werden nur angezeigt. Freischalten lässt sie sich unter
              Einstellungen, Quellen bei der Wärmepumpe. Das Panasonic-Cloud-Modul (CZ-TAW1) sollte vorher abgeklemmt
              sein.
            </Hinweisbox>
          )}
          {!stand.erreichbar && (
            <Hinweisbox art="fehler">
              HeishaMon liefert gerade keine Daten. Befehle kommen möglicherweise nicht an.
            </Hinweisbox>
          )}
          <div className="ui-spalten">
            <Karte titel="Betrieb">
              <div className="ui-reihen">{gruppe("grundbetrieb")}</div>
            </Karte>
            <Karte
              titel="Warmwasser"
              info={
                <p>
                  „Jetzt aufheizen“ startet einen zusätzlichen Durchgang. Ist die Zieltemperatur erreicht, spätestens
                  nach drei Stunden, kehrt die Wärmepumpe in die vorherige Betriebsart zurück.
                </p>
              }
            >
              <div className="ui-reihen">
                {boost?.aktiv ? (
                  <div className="ui-wahlzeile">
                    <div className="ui-schritt-text">
                      <div>
                        <b>Heizt auf {boost.zielTemp} °C</b>
                      </div>
                      {boost.wwTemp != null && <div className="ui-neben">jetzt {nf(boost.wwTemp, 1)} °C</div>}
                    </div>
                    <button
                      type="button"
                      className="ui-btn"
                      disabled={busy}
                      onClick={() =>
                        tue(
                          () => sende("api/heishamon/wwboost/stop"),
                          () => "Aufheizen beendet. Die Wärmepumpe kehrt in die vorherige Betriebsart zurück.",
                        ).then(ladeBoost)
                      }
                    >
                      Beenden
                    </button>
                  </div>
                ) : (
                  <>
                    <Zahlwahl
                      label="Jetzt aufheizen auf"
                      einheit="°C"
                      min={40}
                      max={65}
                      wert={boostTemp}
                      onChange={setBoostTemp}
                      disabled={gesperrt}
                      danach={
                        <button
                          type="button"
                          className="ui-btn haupt"
                          disabled={gesperrt}
                          onClick={() =>
                            tue(
                              () => sende("api/heishamon/wwboost", { temp: boostTemp }),
                              () => `Das Warmwasser wird auf ${boostTemp} °C aufgeheizt.`,
                            ).then(ladeBoost)
                          }
                        >
                          Start
                        </button>
                      }
                    />
                  </>
                )}
                {gruppe("warmwasser")}
              </div>
            </Karte>
          </div>
          <Nur ab="verwalten">
            <HeizkurvenEditor kurve={stand.kurve} frei={!gesperrt} melde={setMeldung} neuLaden={laden} />
            <details className="ui-karte ui-klapp">
              <summary>Einstellungen sichern und wiederherstellen</summary>
              <p className="ui-neben">
                Ein Profil enthält Betriebsart, Temperaturen, Heizkurve und Wochenfahrplan. Sichern geht auch ohne
                freigeschaltete Steuerung.
              </p>
              <form
                className="ui-reihe"
                style={{ margin: "8px 0" }}
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = profilName.trim();
                  if (n) {
                    tue(
                      () => sende("api/heishamon/profiles", { name: n }),
                      (r) =>
                        `„${n}“ gesichert: ${r.anzahl} Werte${r.mitKurve ? ", Heizkurve" : ""}${r.mitFahrplan ? ", Fahrplan" : ""}.`,
                    ).then((ok) => {
                      if (ok) {
                        setProfilName("");
                        ladeProfile();
                      }
                    });
                  }
                }}
              >
                <input
                  className="ui-eingabe"
                  style={{ flex: "1 1 14em", maxWidth: 360 }}
                  aria-label="Name des Profils"
                  placeholder="Name, z. B. Winter"
                  maxLength={80}
                  value={profilName}
                  onChange={(e) => setProfilName(e.target.value)}
                />
                <button type="submit" className="ui-btn" disabled={busy || !profilName.trim()}>
                  Jetzigen Stand sichern
                </button>
              </form>
              {profile.map((p) => (
                <div key={p.id} className="ui-wahlzeile">
                  <div className="ui-schritt-text">
                    <div>{p.name}</div>
                    <div className="ui-neben">{zeit(p.ts)}</div>
                  </div>
                  <div className="ui-reihe">
                    <button
                      type="button"
                      className="ui-btn"
                      disabled={gesperrt}
                      onClick={() => {
                        if (
                          confirm(
                            `Profil „${p.name}“ wiederherstellen? Die Einstellungen werden an die Wärmepumpe gesendet, ein gesicherter Fahrplan ersetzt den jetzigen.`,
                          )
                        ) {
                          tue(
                            () => sende(`api/heishamon/profiles/${p.id}/restore`),
                            () => `„${p.name}“ wird wiederhergestellt.`,
                          );
                        }
                      }}
                    >
                      Wiederherstellen
                    </button>
                    <button
                      type="button"
                      className="ui-btn gefahr"
                      disabled={busy}
                      onClick={() => {
                        if (confirm(`Profil „${p.name}“ löschen?`)) {
                          tue(
                            () => sende(`api/heishamon/profiles/${p.id}`, undefined, "DELETE"),
                            () => `„${p.name}“ gelöscht.`,
                          ).then(ladeProfile);
                        }
                      }}
                    >
                      Löschen
                    </button>
                  </div>
                </div>
              ))}
            </details>
            <details className="ui-karte ui-klapp">
              <summary>Regelung und Service</summary>
              <Hinweisbox>
                Diese Werte beeinflussen das Regelverhalten. Falsche Einstellungen können Effizienz und Komfort
                verschlechtern.
              </Hinweisbox>
              <div className="ui-spalten">
                <div className="ui-reihen">{gruppe("regelung")}</div>
                <div className="ui-reihen">{gruppe("service")}</div>
              </div>
            </details>
          </Nur>
          <details className="ui-karte ui-klapp">
            <summary>Auf Normalzustand zurücksetzen</summary>
            <p>
              Falls eine Einstellung nicht funktioniert: Die Wärmepumpe wird eingeschaltet und auf Heizen mit Warmwasser
              gestellt. Leisemodus, hohe Leistung und Urlaubsmodus gehen aus, ebenso der Fahrplan. Die Heizkurve bleibt
              unverändert.
            </p>
            <button
              type="button"
              className="ui-btn gefahr"
              style={{ marginTop: 8 }}
              disabled={gesperrt}
              onClick={() => {
                if (confirm("Wärmepumpe auf den Normalzustand zurücksetzen? Der Fahrplan wird dabei ausgeschaltet.")) {
                  tue(
                    () => sende("api/heishamon/safe"),
                    () => "Normalzustand gesendet, Fahrplan ausgeschaltet.",
                  );
                }
              }}
            >
              Zurücksetzen
            </button>
          </details>
          <details
            className="ui-karte ui-klapp"
            onToggle={(e) => {
              if (e.currentTarget.open) ladeLog();
            }}
          >
            <summary>Gesendete Befehle</summary>
            {!log ? (
              <div className="ui-leer">Wird geladen …</div>
            ) : log.length === 0 ? (
              <div className="ui-leer">Bisher wurde nichts gesendet.</div>
            ) : (
              <div className="ui-tabrahmen">
                <table className="ui-tab">
                  <thead>
                    <tr>
                      <th scope="col">Zeit</th>
                      <th scope="col">Befehl</th>
                      <th scope="col">Wert</th>
                      <th scope="col">Ergebnis</th>
                    </tr>
                  </thead>
                  <tbody>
                    {log.map((l, i) => (
                      <tr key={i}>
                        <th scope="row">{zeit(l.ts)}</th>
                        <td>{l.cmd}</td>
                        <td>{l.value.length > 24 ? "Kurvenwerte" : l.value}</td>
                        <td className={l.ok ? "ui-gut" : "ui-schlecht"}>{l.ok ? "gesendet" : (l.error ?? "Fehler")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </details>
        </>
      )}
      <Weblinks roles="heatpump" titel="Weboberfläche der Wärmepumpe" />
      <Meldung m={meldung} onZu={zu} />
    </Seite>
  );
}
