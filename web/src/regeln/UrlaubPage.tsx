// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Urlaubsmodus: Zeitraum, was sich währenddessen ändert, und der Dialog der Kachel.

import { useCallback, useEffect, useState } from "react";
import { Dialog } from "../start/KachelTeile";
import { MesswertAuswahl, type Punktwahl } from "../quellen/QuellenTeile";
import { darf, Nur } from "../rahmen/rechte";
import { Hinweisbox, Karte, Klappzeile, Meldung, Schalter, Seite, type Rueckmeldung } from "../ui/Bausteine";
import { SpeicherLeiste } from "../ui/entwurf";
import { DatumFeld, Formular, Haken, WahlFeld, ZahlFeld } from "../ui/Formular";
import { isoLokal } from "../ui/zeitraum";
import { sende } from "../rahmen/server";

interface Einstellungen {
  schwelleWatt: number;
  bestaetigungMin: number;
  verbraucher: string[];
  hue: string[];
  wasser: boolean;
  regel: string | null;
}

export interface Urlaub extends Einstellungen {
  zustand: "aus" | "geplant" | "laeuft";
  start: string | null;
  ende: string | null;
  merker: { id: string; name: string; nutzer: string[] } | null;
  meldungen: Array<{ id: string; name: string; detail: string; seit: string }>;
  auswahl: { verbraucher: Array<{ id: string; label: string }>; wasserzaehler: boolean };
}

const tag = (s: string) =>
  `${new Date(`${s.slice(0, 10)}T12:00:00`).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" })}${s.length > 10 ? `, ${s.slice(11)} Uhr` : ""}`;

// Zustand des Urlaubsmodus in wenigen Worten.
export const urlaubText = (u: Urlaub): string => {
  if (u.zustand === "aus") return "Aus";
  if (u.zustand === "geplant") return `ab ${tag(u.start!)}${u.ende ? ` bis ${tag(u.ende)}` : ""}`;
  if (u.ende) return `bis ${tag(u.ende)}`;
  return "läuft, ohne Ende";
};

// Darf der angemeldete Nutzer den Urlaubsmodus bedienen?
export const darfUrlaub = () => darf("bedienen", "zugang");

// Zeitraum festlegen und einschalten, von der Kachel und der Seite aus.
export function UrlaubDialog({
  urlaub,
  onZu,
  onFertig,
}: {
  urlaub: Urlaub;
  onZu: () => void;
  onFertig: (u: Urlaub) => void;
}) {
  const heute = isoLokal();
  const teile = (t: string | null, tag: string) => [t?.slice(0, 10) ?? tag, t?.slice(11) ?? ""];
  const [[start, startzeit], setStart] = useState(() => teile(urlaub.start, heute));
  const [[ende, endzeit], setEnde] = useState(() => teile(urlaub.ende, ""));
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const falsch =
    ende && new Date(`${ende}T${endzeit || "23:59"}`) < new Date()
      ? "Das Ende liegt in der Vergangenheit."
      : ende && start && `${ende}T${endzeit || "23:59"}` <= `${start}T${startzeit || "00:00"}`
        ? "Das Ende liegt vor dem Beginn."
        : null;

  const los = async () => {
    setBusy(true);
    const ergebnis: any = await sende("api/urlaub/schalten", {
      an: true,
      start:
        start && new Date(`${start}T${startzeit || "00:00"}`) > new Date()
          ? `${start}${startzeit ? `T${startzeit}` : ""}`
          : null,
      ende: ende ? `${ende}${endzeit ? `T${endzeit}` : ""}` : null,
    });

    setBusy(false);
    if (ergebnis.ok) {
      onFertig(ergebnis);
      onZu();
    } else {
      setFehler(ergebnis.error ?? "Das hat nicht geklappt.");
    }
  };

  return (
    <Dialog
      titel="Urlaubsmodus"
      onZu={onZu}
      fuss={
        <>
          <button type="button" className="ui-btn" onClick={onZu}>
            Abbrechen
          </button>
          <button type="button" className="ui-btn haupt" disabled={busy || !!falsch} onClick={los}>
            {urlaub.zustand === "aus" ? "Einschalten" : "Übernehmen"}
          </button>
        </>
      }
    >
      <Formular eng>
        <DatumFeld label="Beginn" wert={start} onChange={(v) => setStart([v, startzeit])} />
        <DatumFeld
          label="Uhrzeit Beginn"
          art="time"
          wert={startzeit}
          disabled={!start}
          onChange={(v) => setStart([start, v])}
        />
      </Formular>
      <Formular eng>
        <DatumFeld label="Ende" wert={ende} onChange={(v) => setEnde([v, endzeit])} />
        <DatumFeld
          label="Uhrzeit Ende"
          art="time"
          wert={endzeit}
          disabled={!ende}
          onChange={(v) => setEnde([ende, v])}
        />
      </Formular>
      <p className="ui-neben">
        {!ende
          ? "Ohne Ende läuft er, bis du ihn ausschaltest."
          : endzeit
            ? `Um ${endzeit} Uhr schaltet er sich selbst aus.`
            : "Der Tag zählt ganz mit, um Mitternacht schaltet er sich selbst aus. Mit Uhrzeit endet er schon vor deiner Rückkehr."}
      </p>
      {(falsch ?? fehler) && (
        <p role="alert" className="ui-schlecht">
          {falsch ?? fehler}
        </p>
      )}
    </Dialog>
  );
}

export function UrlaubPage() {
  const [urlaub, setUrlaub] = useState<Urlaub | null>(null);
  const [ladefehler, setLadefehler] = useState(false);
  const [entwurf, setEntwurf] = useState<Einstellungen | null>(null);
  const [hue, setHue] = useState<Punktwahl[]>([]);
  const [regeln, setRegeln] = useState<Array<[string, string]>>([]);
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const dialogZu = useCallback(() => setDialog(false), []);
  const lade = useCallback(async () => {
    try {
      const r = await fetch("api/urlaub");
      const j = await r.json();
      if (!r.ok) throw 0;
      setUrlaub(j);
      setLadefehler(false);
    } catch {
      setLadefehler(true);
    }
  }, []);

  useEffect(() => {
    void lade();
    const t = setInterval(lade, 15000);
    return () => clearInterval(t);
  }, [lade]);

  useEffect(() => {
    // Bewegung melden auch die Sensoren einer Zentrale oder aus Home Assistant.
    const hole = (u: string) =>
      fetch(u)
        .then((r) => r.json())
        .then((j) => j.devices ?? [])
        .catch(() => []);

    void Promise.all([hole("api/hue/devices"), hole("api/ccu/devices")]).then(([hueDaten, ccuDaten]) =>
      setHue(
        [...hueDaten, ...ccuDaten.filter((x: any) => x.kind === "motion").map((x: any) => ({ ...x, serviceId: x.id }))]
          .filter((x: any) => x.kind === "light" || x.kind === "motion")
          .map((x: any) => ({
            id: x.serviceId,
            l: x.name,
            h: x.room,
            gruppe: x.kind === "motion" ? "Bewegungsmelder, melden bei Bewegung" : "Leuchten, melden beim Einschalten",
          })),
      ),
    );

    fetch("api/rules")
      .then((r) => r.json())
      .then((j) => setRegeln((Array.isArray(j) ? j : []).map((r: any): [string, string] => [r.id, r.name])))
      .catch(() => {});
  }, []);

  if (!urlaub) {
    return (
      <Seite titel="Urlaubsmodus">
        {ladefehler ? (
          <Hinweisbox art="fehler">
            Der Urlaubsmodus konnte nicht geladen werden.{" "}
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
    );
  }

  const einstellungen: Einstellungen = entwurf ?? {
    schwelleWatt: urlaub.schwelleWatt,
    bestaetigungMin: urlaub.bestaetigungMin,
    verbraucher: urlaub.verbraucher,
    hue: urlaub.hue,
    wasser: urlaub.wasser,
    regel: urlaub.regel,
  };

  const setze = (p: Partial<Einstellungen>) => setEntwurf({ ...einstellungen, ...p });
  const aktiv = urlaub.zustand !== "aus";
  const gewaehlt = [...einstellungen.verbraucher, ...einstellungen.hue];
  const hueIds = new Set([...hue.map((h) => h.id), ...einstellungen.hue]);
  const aus = async () => {
    setBusy(true);
    const ergebnis: any = await sende("api/urlaub/schalten", { an: false });
    setBusy(false);
    if (ergebnis.ok) setUrlaub(ergebnis);
    setMeldung(
      ergebnis.ok
        ? { ok: true, text: "Urlaubsmodus ausgeschaltet." }
        : { ok: false, text: ergebnis.error ?? "Das hat nicht geklappt." },
    );
  };

  const loeseAb = async () => {
    setBusy(true);
    const ergebnis: any = await sende("api/urlaub/regel-abloesen", {});
    setBusy(false);
    if (ergebnis.ok) {
      setUrlaub(ergebnis);
      setEntwurf(null);
      setRegeln((l) => l.filter(([id]) => id !== urlaub.merker?.id));
    }

    setMeldung(
      ergebnis.ok
        ? { ok: true, text: "Die Regel ist gelöscht, der Schalter übernimmt." }
        : { ok: false, text: ergebnis.error ?? "Das hat nicht geklappt." },
    );
  };

  const speichern = async () => {
    setBusy(true);
    const ergebnis: any = await sende("api/urlaub", entwurf);
    setBusy(false);
    if (ergebnis.ok) {
      setUrlaub(ergebnis);
      setEntwurf(null);
    }
    setMeldung(
      ergebnis.ok
        ? { ok: true, text: "Einstellungen gespeichert." }
        : { ok: false, text: `Nicht gespeichert: ${ergebnis.error}` },
    );
  };

  return (
    <Seite
      titel="Urlaubsmodus"
      info={
        <>
          <p>
            Solange der Urlaubsmodus läuft, meldet FLUX, wenn ein ausgewähltes Gerät Strom zieht, Licht angeht, sich
            etwas bewegt oder Wasser fließt.
          </p>
          <p>Schneller schaltest du ihn auf der Übersicht: „Anpassen“, „Kachel“, „Urlaubsmodus“.</p>
          <p>Wohin die Meldungen gehen, legst du unter Benachrichtigungen fest.</p>
        </>
      }
    >
      <Karte
        titel={urlaub.zustand === "laeuft" ? "Läuft" : urlaub.zustand === "geplant" ? "Geplant" : "Ausgeschaltet"}
        zusatz={aktiv ? urlaubText(urlaub) : undefined}
        rechts={
          <Schalter
            aktiv={aktiv}
            disabled={busy || !darfUrlaub()}
            label="Urlaubsmodus"
            onChange={(v) => (v ? setDialog(true) : void aus())}
          />
        }
      >
        {urlaub.zustand === "laeuft" && !urlaub.meldungen.length && (
          <div className="ui-neben">Bisher ist nichts Auffälliges passiert.</div>
        )}
        {urlaub.zustand === "aus" && (
          <div className="ui-neben">Beim Einschalten legst du fest, wie lange er läuft, auf Wunsch mit Uhrzeit.</div>
        )}
        {urlaub.meldungen.map((meldungsart) => (
          <Klappzeile
            key={meldungsart.id}
            punkt="#c62f26"
            name={meldungsart.name}
            neben={`seit ${new Date(meldungsart.seit).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })} Uhr`}
          >
            <p>{meldungsart.detail}</p>
            <a href="#/anomalie">Bewerten oder ausblenden</a>
          </Klappzeile>
        ))}
        {aktiv && darfUrlaub() && (
          <button type="button" className="ui-btn ui-abstand" onClick={() => setDialog(true)}>
            Zeitraum ändern
          </button>
        )}
        {!gewaehlt.length && !(einstellungen.wasser && urlaub.auswahl.wasserzaehler) && (
          <Hinweisbox>Es ist noch nichts ausgewählt, das FLUX überwachen soll.</Hinweisbox>
        )}
      </Karte>
      <Nur ab="verwalten">
        <Karte
          titel="Was überwacht wird"
          info={
            <>
              <p>
                Wasser, Licht und Bewegung meldet FLUX sofort, beim Wasser schon den ersten Liter, den der Zähler
                weiterzählt. Wasser und Bewegung prüft es einmal in der Minute.
              </p>
              <p>Geräte, die immer laufen, wie den Kühlschrank, wählst du nicht aus.</p>
            </>
          }
        >
          {urlaub.auswahl.wasserzaehler && (
            <Haken
              aktiv={einstellungen.wasser}
              label="Sofort melden, wenn Wasser fließt"
              onChange={(wasser) => setze({ wasser })}
            />
          )}
          <details className="qu-mehr">
            <summary>Geräte ({gewaehlt.length} gewählt)</summary>
            <MesswertAuswahl
              liste={[
                ...urlaub.auswahl.verbraucher.map((v) => ({
                  id: v.id,
                  l: v.label,
                  gruppe: "Verbraucher, melden bei Stromverbrauch",
                })),
                ...hue,
              ]}
              gewaehlt={gewaehlt}
              leer="Keine Geräte vorhanden."
              onChange={(l) =>
                setze({ verbraucher: l.filter((x) => !hueIds.has(x)), hue: l.filter((x) => hueIds.has(x)) })
              }
            />
          </details>
          <Formular eng>
            <ZahlFeld
              label="Gerät läuft ab"
              einheit="W"
              min={1}
              wert={einstellungen.schwelleWatt}
              onChange={(v) => {
                if (v !== "") setze({ schwelleWatt: v });
              }}
            />
            <ZahlFeld
              label="Meldet Geräte erst nach"
              einheit="min"
              min={0}
              wert={einstellungen.bestaetigungMin}
              onChange={(v) => {
                if (v !== "") setze({ bestaetigungMin: v });
              }}
            />
          </Formular>
        </Karte>
        {urlaub.merker ? (
          <Karte
            titel={`Regel „${urlaub.merker.name}“ ist doppelt`}
            info={
              <p>
                Startest du die Regel von außen, zum Beispiel über einen Taster oder einen Kurzbefehl, dann stelle das
                vorher um. Nach dem Löschen gibt es sie nicht mehr.
              </p>
            }
          >
            <p>
              Sie schaltet selbst nichts und merkt sich nur, dass Urlaub ist. Das übernimmt der Schalter oben.{" "}
              {urlaub.merker.nutzer.length > 0 && (
                <>
                  {urlaub.merker.nutzer.map((n) => `„${n}“`).join(", ")}{" "}
                  {urlaub.merker.nutzer.length === 1 ? "fragt" : "fragen"} sie noch ab und{" "}
                  {urlaub.merker.nutzer.length === 1 ? "richtet" : "richten"} sich danach nach dem Schalter.
                </>
              )}
            </p>
            <button
              type="button"
              className="ui-btn haupt ui-abstand"
              disabled={busy || !!entwurf}
              onClick={() => {
                if (
                  window.confirm(
                    `Regel „${urlaub.merker!.name}“ löschen${urlaub.merker!.nutzer.length ? " und die anderen Regeln umstellen" : ""}?`,
                  )
                ) {
                  void loeseAb();
                }
              }}
            >
              {urlaub.merker.nutzer.length ? "Umstellen und Regel löschen" : "Regel löschen"}
            </button>
          </Karte>
        ) : einstellungen.regel ? (
          <Karte
            titel="Regel, die mitläuft"
            info={
              <p>
                Sie startet mit dem Urlaub und endet mit ihm. Ihre eigenen Bedingungen gelten weiter. Einfacher geht es
                inzwischen mit der Bedingung „Urlaubsmodus“ in der Regel selbst.
              </p>
            }
          >
            <Formular>
              <WahlFeld
                label="Regel"
                breit
                wert={einstellungen.regel}
                onChange={(v) => setze({ regel: v || null })}
                optionen={[
                  ["", "keine"],
                  ...regeln,
                  ...(regeln.length && !regeln.some(([id]) => id === einstellungen.regel)
                    ? [[einstellungen.regel, "gelöschte Regel"] as [string, string]]
                    : []),
                ]}
              />
            </Formular>
          </Karte>
        ) : (
          <Karte titel="Was zusätzlich passieren soll">
            <p>
              Lege dafür eine <a href="#/automatisierung">Regel</a> mit der Bedingung „Urlaubsmodus läuft“ an, zum
              Beispiel um die Heizung abzusenken oder abends das Licht zu schalten.
            </p>
          </Karte>
        )}
      </Nur>
      {dialog && (
        <UrlaubDialog
          urlaub={urlaub}
          onZu={dialogZu}
          onFertig={(n) => {
            setUrlaub(n);
            setMeldung({ ok: true, text: n.zustand === "geplant" ? "Urlaub ist geplant." : "Urlaubsmodus läuft." });
          }}
        />
      )}
      <SpeicherLeiste offen={!!entwurf} busy={busy} onSpeichern={speichern} onVerwerfen={() => setEntwurf(null)} />
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
