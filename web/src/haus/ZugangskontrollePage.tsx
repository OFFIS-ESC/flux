// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Zugangskontrolle“: Codes und Karten, und was sie auslösen.

import { useCallback, useEffect, useState } from "react";
import { Aktionen } from "../regeln/RegelEditor";
import { useRegelDaten } from "../regeln/regelModell";
import {
  Hinweisbox,
  Karte,
  Klappzeile,
  Meldung,
  Schalter,
  Seite,
  Werteliste,
  type Rueckmeldung,
} from "../ui/Bausteine";
import { DatumFeld, Formular, Mehrfach, TextFeld, WahlFeld, ZahlFeld } from "../ui/Formular";
import { sende } from "../rahmen/server";
import { useMqttSchutz } from "../nutzer/MqttSchutz";

type Art = "card" | "pin" | "kombi";

interface Eintrag {
  id: string;
  art: Art;
  wert: string;
  pinWert?: string;
  kombiTimeoutSek?: number;
  name: string;
  aktiv: boolean;
  wochentage?: number[];
  vonUhr?: string;
  bisUhr?: string;
  ablauf?: string;
  aktionen: any[];
  ausloeseRegeln?: string[];
}

interface Ereignis {
  id: number;
  ts: string;
  art: string;
  wert: string;
  bits: number | null;
  ergebnis: string | null;
  name: string | null;
}

interface Leser {
  sourceId: string;
  label: string;
  online: boolean | null;
  uptimeS?: number | null;
  topicBasis?: string;
  nachrichtenEmpfangen?: boolean;
  letztesEreignis?: { art: string; ts: string };
  gesperrtBis?: number | null;
  mqtt?: {
    extern: boolean;
    verbunden: boolean;
    offlineSeitMs?: number | null;
    fehler?: string | null;
    brokerLaeuft?: boolean;
    clients?: number;
    clientListe?: Array<{ id: string; seitMs: number }>;
  };
}

const ART: Array<[Art, string]> = [
  ["card", "Karte oder Anhänger"],
  ["pin", "PIN"],
  ["kombi", "Karte und PIN"],
];

const TAGE = [
  { v: 1, l: "Mo" },
  { v: 2, l: "Di" },
  { v: 3, l: "Mi" },
  { v: 4, l: "Do" },
  { v: 5, l: "Fr" },
  { v: 6, l: "Sa" },
  { v: 0, l: "So" },
];

const ERGEBNIS: Record<string, string> = {
  ok: "Zutritt",
  denied: "abgewiesen",
  granted: "Zutritt",
  gesperrt: "Tastenfeld gesperrt",
  abgelaufen: "gilt gerade nicht",
  "kombi-zeit": "PIN zu spät",
  "pin-erwartet": "wartet auf PIN",
};

const zeit = (sekunden: string) => {
  const datum = new Date(sekunden);
  return isNaN(datum.getTime())
    ? sekunden
    : datum.toLocaleString("de-DE", {
        day: "numeric",
        month: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
};

const dauer = (s: number) => {
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`;
  if (s < 172800) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} Tagen`;
};

// Ältere Einträge führten auszulösende Regeln getrennt. Sie erscheinen hier als
// Aktion „Regel ausführen" und werden beim nächsten Speichern so übernommen.
const angepasst = (l: Eintrag[]): Eintrag[] =>
  l.map((e) =>
    e.ausloeseRegeln?.length
      ? {
          ...e,
          aktionen: [...(e.aktionen ?? []), ...e.ausloeseRegeln.map((ruleId) => ({ type: "rule", ruleId }))],
          ausloeseRegeln: undefined,
        }
      : e,
  );

const gilt = (eintrag: Eintrag) => {
  const tage = eintrag.wochentage;
  const teile = [
    !tage || tage.length === 7
      ? ""
      : tage.length === 0
        ? "kein Tag gewählt"
        : TAGE.filter((x) => tage.includes(x.v))
            .map((x) => x.l)
            .join(", "),
    eintrag.vonUhr || eintrag.bisUhr ? `${eintrag.vonUhr ?? "0:00"} bis ${eintrag.bisUhr ?? "24:00"} Uhr` : "",
    eintrag.ablauf ? `bis ${new Date(`${eintrag.ablauf}T12:00:00`).toLocaleDateString("de-DE")}` : "",
  ].filter(Boolean);

  return teile.length ? teile.join(", ") : "immer gültig";
};

export function ZugangskontrollePage() {
  const [gespeichert, setGespeichert] = useState<Eintrag[] | null>(null);
  const [entwurf, setEntwurf] = useState<Eintrag[] | null>(null); // null = nichts geändert
  const [neu, setNeu] = useState<string | null>(null);
  const [regeln, setRegeln] = useState<Array<[string, string]>>([]);
  const [log, setLog] = useState<Ereignis[] | null>(null);
  const [leser, setLeser] = useState<Leser[]>([]);
  const [zeigen, setZeigen] = useState(false);
  const [mehr, setMehr] = useState(25);
  const [ladefehler, setLadefehler] = useState(false);
  const [busy, setBusy] = useState(false);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);

  useEffect(() => {
    fetch("api/access/entries")
      .then((r) => r.json())
      .then((j) => {
        if (!j.ok) throw new Error();
        setGespeichert(angepasst(j.entries ?? []));
      })
      .catch(() => setLadefehler(true));

    fetch("api/rules")
      .then((r) => r.json())
      .then((j) =>
        setRegeln((Array.isArray(j) ? j : (j.rules ?? [])).map((r: any) => [r.id, r.name] as [string, string])),
      )
      .catch(() => {});

    const lade = () => {
      fetch("api/access/log?limit=200")
        .then((r) => r.json())
        .then((j) => setLog(j.eintraege ?? []))
        .catch(() => setLog((p) => p ?? []));
      fetch("api/access/status")
        .then((r) => r.json())
        .then((j) => setLeser(j.reader ?? []))
        .catch(() => {});
    };

    lade();
    const wecker = setInterval(lade, 3000);
    return () => clearInterval(wecker);
  }, []);

  const liste = entwurf ?? gespeichert ?? [];
  const setze = (id: string, p: Partial<Eintrag>) => setEntwurf(liste.map((e) => (e.id === id ? { ...e, ...p } : e)));
  const anlegen = (p: Partial<Eintrag>) => {
    const id = String(Date.now());
    setNeu(id);
    setEntwurf([...liste, { id, art: "card", wert: "", name: "", aktiv: true, aktionen: [], ...p }]);
  };

  const schreibe = async (eintraege: Eintrag[], text: string) => {
    setBusy(true);
    const ergebnis = await sende("api/access/entries", {
      entries: eintraege.map((e) => (e.wochentage?.length === 7 ? { ...e, wochentage: undefined } : e)),
    });
    if (ergebnis.ok) {
      setGespeichert(angepasst(ergebnis.entries ?? eintraege));
      setEntwurf(null);
    }
    setMeldung(ergebnis.ok ? { ok: true, text } : { ok: false, text: `Nicht gespeichert: ${ergebnis.error}` });
    setBusy(false);
  };

  const speichern = () => {
    // Eine leere Tagesliste bedeutet für den Server „jeden Tag gültig". Deshalb nie leer speichern.
    const ohneTag = liste.find((e) => e.wochentage?.length === 0);
    const ohneWert = liste.find((e) => e.aktiv && (!e.wert.trim() || (e.art === "kombi" && !e.pinWert?.trim())));
    if (ohneTag) {
      return setMeldung({
        ok: false,
        text: `Bei „${ohneTag.name || "ohne Name"}“ ist kein Wochentag gewählt. Zum Sperren schalte den Eintrag aus.`,
      });
    }

    if (ohneWert) {
      return setMeldung({ ok: false, text: `Bei „${ohneWert.name || "ohne Name"}“ fehlt die Kartennummer oder PIN.` });
    }
    void schreibe(liste, "Berechtigungen gespeichert.");
  };

  const daten = useRegelDaten(regeln);
  const [schutz] = useMqttSchutz(30_000);
  const geheim = (art: string, w: string) => (art !== "card" && !zeigen ? "••••" : w);

  return (
    <Seite
      titel="Zugangskontrolle"
      info={
        <>
          <p>
            Hier legst du fest, welche Karten und PINs gelten und was sie auslösen. Der Leser bestätigt gültige Eingaben
            mit Licht und Ton, alle anderen weist er ab. Nach fünf falschen Eingaben in Folge nimmt das Tastenfeld für
            einige Minuten keine PIN mehr an.
          </p>
          <p>
            Eine neue Karte trägst du am einfachsten so ein: an den Leser halten und unten im Protokoll „Übernehmen“
            wählen.
          </p>
          <p>
            Bei falschen Eingaben kann FLUX dich aufs Handy benachrichtigen. Wähle dazu in{" "}
            <a href="#/profil">deinem Profil</a> im Kanal „Zugangskontrolle“ die Meldung „Falsche PIN oder unbekannte
            Karte“.
          </p>
        </>
      }
    >
      {schutz?.stufe === "aus" && leser.some((r) => r.mqtt && !r.mqtt.extern) && (
        <Hinweisbox art="fehler">
          Die Verbindung zum Leser ist nicht geschützt. Wer im Heimnetz ist, kann Karten und PINs mitlesen und damit
          womöglich die Tür öffnen. <a href="#/zugriff">Jetzt schützen</a>
        </Hinweisbox>
      )}
      {leser
        .filter((r) => r.gesperrtBis)
        .map((leser) => (
          <Hinweisbox key={leser.sourceId} art="fehler">
            Zu viele falsche Eingaben an „{leser.label}“. PINs gelten dort bis{" "}
            {new Date(leser.gesperrtBis!).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr
            nicht, Karten öffnen weiter.{" "}
            <button
              type="button"
              className="ui-btn"
              onClick={async () => {
                const x = await sende("api/access/entsperren", { sourceId: leser.sourceId });
                if (x.ok)
                  setLeser((l) => l.map((y) => (y.sourceId === leser.sourceId ? { ...y, gesperrtBis: null } : y)));
                setMeldung(
                  x.ok ? { ok: true, text: "Sperre aufgehoben." } : { ok: false, text: `Nicht aufgehoben: ${x.error}` },
                );
              }}
            >
              Sperre aufheben
            </button>
          </Hinweisbox>
        ))}
      {leser.length > 0 && (
        <Karte titel="Leser">
          {leser.map((leser) => {
            const broker = leser.mqtt;
            return (
              <Klappzeile
                key={leser.sourceId}
                punkt={leser.online ? "#3d9142" : leser.online === false ? "#c62f26" : "#a9b6ae"}
                name={leser.label}
                neben={leser.letztesEreignis ? `zuletzt benutzt ${zeit(leser.letztesEreignis.ts)}` : undefined}
                wert={leser.online ? "bereit" : leser.online === false ? "nicht erreichbar" : "unbekannt"}
              >
                {broker?.extern && !broker.verbunden && (
                  <Hinweisbox art="fehler">
                    Keine Verbindung zum externen MQTT-Broker
                    {broker.offlineSeitMs != null && `, seit ${dauer(broker.offlineSeitMs / 1000)}`}. FLUX versucht es
                    weiter.
                    {broker.fehler && ` Letzter Fehler: ${broker.fehler}`}
                  </Hinweisbox>
                )}
                {broker && !broker.extern && broker.brokerLaeuft && !broker.clients && (
                  <Hinweisbox>
                    Am eingebauten MQTT-Broker ist kein Gerät angemeldet. Prüfe, ob der Leser diesen Rechner und Port
                    1883 verwendet.
                  </Hinweisbox>
                )}
                {leser.nachrichtenEmpfangen === false && (
                  <Hinweisbox>
                    Vom Leser kam noch keine Nachricht. Erwartet werden {leser.topicBasis}/status, /card und /pin.
                  </Hinweisbox>
                )}
                <Werteliste
                  zeilen={[
                    leser.uptimeS != null && leser.online === true && ["In Betrieb seit", dauer(leser.uptimeS)],
                    broker && [
                      "MQTT-Broker",
                      broker.extern
                        ? `extern, ${broker.verbunden ? "verbunden" : "getrennt"}`
                        : broker.brokerLaeuft
                          ? `eingebaut, ${broker.clients ?? 0} Geräte`
                          : "aus",
                    ],
                    ...(broker?.clientListe ?? []).map((c): [string, string] => [
                      c.id,
                      `seit ${dauer(c.seitMs / 1000)}`,
                    ]),
                  ]}
                />
              </Klappzeile>
            );
          })}
        </Karte>
      )}
      <Karte
        titel="Berechtigungen"
        rechts={
          <button type="button" className="ui-btn" disabled={!gespeichert} onClick={() => anlegen({})}>
            Neuer Eintrag
          </button>
        }
      >
        {ladefehler ? (
          <Hinweisbox art="fehler">
            Die Berechtigungen konnten nicht geladen werden. Bitte lade die Seite neu.
          </Hinweisbox>
        ) : !gespeichert ? (
          <div className="ui-leer">Wird geladen …</div>
        ) : liste.length === 0 ? (
          <div className="ui-leer">Es gibt noch keine Berechtigungen.</div>
        ) : (
          liste.map((eintrag) => (
            <Klappzeile
              key={eintrag.id}
              auf={eintrag.id === neu && "hin"}
              name={eintrag.name || "ohne Name"}
              neben={`${ART.find(([v]) => v === eintrag.art)?.[1]}, ${gilt(eintrag)}`}
              ruht={!eintrag.aktiv}
              rechts={
                <Schalter
                  aktiv={eintrag.aktiv}
                  label={`${eintrag.name || "Eintrag"} gültig`}
                  onChange={(aktiv) => setze(eintrag.id, { aktiv })}
                />
              }
            >
              <Formular>
                <TextFeld
                  label="Name"
                  wert={eintrag.name}
                  platzhalter="z. B. Schlüsselanhänger"
                  onChange={(name) => setze(eintrag.id, { name })}
                />
                <WahlFeld
                  label="Art"
                  wert={eintrag.art}
                  optionen={ART}
                  onChange={(art) => setze(eintrag.id, { art })}
                />
                <TextFeld
                  label={eintrag.art === "pin" ? "PIN" : "Kartennummer"}
                  wert={eintrag.wert}
                  verdeckt={eintrag.art === "pin" && !zeigen}
                  onChange={(wert) => setze(eintrag.id, { wert: wert.trim() })}
                />
                {eintrag.art === "kombi" && (
                  <>
                    <TextFeld
                      label="danach PIN"
                      wert={eintrag.pinWert ?? ""}
                      verdeckt={!zeigen}
                      onChange={(v) => setze(eintrag.id, { pinWert: v.trim() })}
                    />
                    <ZahlFeld
                      label="Zeit für die PIN"
                      einheit="s"
                      min={2}
                      max={60}
                      wert={eintrag.kombiTimeoutSek ?? 8}
                      onChange={(v) => {
                        if (v !== "") setze(eintrag.id, { kombiTimeoutSek: v });
                      }}
                    />
                  </>
                )}
              </Formular>
              <div className="ui-zwischen">Gültig an</div>
              <Mehrfach
                label="Wochentage"
                optionen={TAGE}
                istGewaehlt={(t) => !eintrag.wochentage || eintrag.wochentage.includes(t)}
                onToggle={(t) => {
                  const c = eintrag.wochentage ?? TAGE.map((x) => x.v);
                  setze(eintrag.id, { wochentage: c.includes(t) ? c.filter((x) => x !== t) : [...c, t] });
                }}
              />
              <div style={{ marginTop: 10 }}>
                <Formular eng>
                  <DatumFeld
                    art="time"
                    label="von"
                    wert={eintrag.vonUhr}
                    onChange={(v) => setze(eintrag.id, { vonUhr: v || undefined })}
                  />
                  <DatumFeld
                    art="time"
                    label="bis"
                    wert={eintrag.bisUhr}
                    onChange={(v) => setze(eintrag.id, { bisUhr: v || undefined })}
                  />
                  <DatumFeld
                    label="letzter Tag"
                    wert={eintrag.ablauf}
                    onChange={(v) => setze(eintrag.id, { ablauf: v || undefined })}
                  />
                </Formular>
              </div>
              <div className="ui-zwischen">Bei gültigem Zutritt</div>
              <Aktionen
                aktionen={eintrag.aktionen ?? []}
                daten={daten}
                phase="on"
                ohne={["timer"]}
                leer="Noch keine Aktion. Der Zutritt wird nur protokolliert."
                onChange={(aktionen) => setze(eintrag.id, { aktionen })}
              />
              <button
                type="button"
                className="ui-btn gefahr"
                style={{ marginTop: 12 }}
                onClick={() => setEntwurf(liste.filter((x) => x.id !== eintrag.id))}
              >
                Eintrag löschen
              </button>
            </Klappzeile>
          ))
        )}
        {entwurf && (
          <div className="wp-speichern">
            <span>Es gibt nicht gespeicherte Änderungen.</span>
            <button type="button" className="ui-btn haupt" disabled={busy} onClick={speichern}>
              Speichern
            </button>
            <button type="button" className="ui-btn" disabled={busy} onClick={() => setEntwurf(null)}>
              Verwerfen
            </button>
          </div>
        )}
      </Karte>
      <Karte
        titel="Protokoll"
        rechts={
          <button type="button" className="ui-btn" aria-pressed={zeigen} onClick={() => setZeigen(!zeigen)}>
            {zeigen ? "PINs verbergen" : "PINs zeigen"}
          </button>
        }
      >
        {!log ? (
          <div className="ui-leer">Wird geladen …</div>
        ) : log.length === 0 ? (
          <div className="ui-leer">Bisher wurde keine Karte gelesen und keine PIN eingegeben.</div>
        ) : (
          <>
            {log.slice(0, mehr).map((ereignis) => {
              const art = ereignis.art === "pin" ? "pin" : "card";
              const bekannt = liste.some((x) => x.wert === ereignis.wert || x.pinWert === ereignis.wert);
              const erg = ereignis.ergebnis ? (ERGEBNIS[ereignis.ergebnis] ?? ereignis.ergebnis) : null;
              return (
                <Klappzeile
                  key={ereignis.id}
                  punkt={ereignis.ergebnis === "ok" ? "#3d9142" : "#a9b6ae"}
                  name={ereignis.name || (bekannt ? "bekannt" : "unbekannt")}
                  neben={`${zeit(ereignis.ts)}, ${art === "pin" ? "PIN" : "Karte"} ${geheim(art, ereignis.wert)}${ereignis.bits ? `, ${ereignis.bits} Bit` : ""}${!bekannt && erg && erg !== "unbekannt" ? `, ${erg}` : ""}`}
                  wert={bekannt ? (erg ?? undefined) : undefined}
                  rechts={
                    !bekannt && gespeichert ? (
                      <button
                        type="button"
                        className="ui-btn"
                        onClick={() => {
                          anlegen({ art, wert: ereignis.wert });
                          setMeldung({
                            ok: true,
                            text: "Als neue Berechtigung angelegt. Bitte Name und Aktionen ergänzen und speichern.",
                          });
                        }}
                      >
                        Übernehmen
                      </button>
                    ) : undefined
                  }
                />
              );
            })}
            {log.length > mehr && (
              <button type="button" className="ui-btn" style={{ marginTop: 10 }} onClick={() => setMehr(mehr + 50)}>
                Ältere anzeigen
              </button>
            )}
          </>
        )}
      </Karte>
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
