// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wochenplan der Saugroboter. Am Rechner ein Raster, in dem sich Termine ziehen lassen, am Handy eine Liste je Tag.

import { useRef, useState, type PointerEvent } from "react";
import { Dialog } from "../start/KachelTeile";
import { Karte } from "../ui/Bausteine";
import { DatumFeld, Formular, Haken, Mehrfach, WahlFeld } from "../ui/Formular";
import { dfarbe } from "../ui/design";
import { isoLokal } from "../ui/zeitraum";
import { ARTFARBE, auftragText, neueKennung, type Auftrag, type Stand, type Termin } from "./daten";

const TAGE = [1, 2, 3, 4, 5, 6, 0];
const KURZ = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const LANG = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const STUNDE = 46;
const min = (z: string) => Number(z.slice(0, 2)) * 60 + Number(z.slice(3));
const uhrzeit = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

// Datum, an dem dieser Wochentag das nächste Mal dran ist, heute eingeschlossen, solange die Uhrzeit noch kommt.
const naechsterTag = (t: Termin): string => {
  const d = new Date();
  const n = (t.tag - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + (n === 0 && min(t.zeit) <= d.getHours() * 60 + d.getMinutes() ? 7 : n));
  return isoLokal(d);
};

const faelltAus = (t: Termin) => t.aus === naechsterTag(t);
type Entwurf = { t: Termin; tage: number[]; neu: boolean };

export function Wochenplan({
  stand,
  darfAendern,
  speichere,
  onAuftrag,
}: {
  stand: Stand;
  darfAendern: boolean;
  speichere: (p: Partial<Pick<Stand, "plan" | "imUrlaub">>, text: string) => Promise<boolean>;
  onAuftrag: () => void;
}) {
  const [entwurf, setEntwurf] = useState<Entwurf | null>(null);
  const [zug, setZug] = useState<{ id: string; x: number; y: number; dx: number; dy: number } | null>(null);
  const raster = useRef<HTMLDivElement>(null);
  const auftrag = (id: string): Auftrag | undefined => stand.auftraege.find((a) => a.id === id);
  const sortiert = [...stand.plan].sort((a, b) => min(a.zeit) - min(b.zeit));
  const heute = new Date().getDay();
  const ersteStunde = Math.min(8, ...sortiert.map((t) => Math.floor(min(t.zeit) / 60)));
  const bis = Math.max(19, ...sortiert.map((t) => Math.floor(min(t.zeit) / 60) + 1));
  const neu = (tag: number, zeit = "09:00") => {
    if (darfAendern) {
      setEntwurf({
        t: { id: neueKennung(), tag, zeit, auftrag: stand.auftraege[0]?.id ?? "", an: true },
        tage: [tag],
        neu: true,
      });
    }
  };

  const ziel = (t: Termin): { tag: number; zeit: string } => {
    if (!zug || zug.id !== t.id || !raster.current) return t;
    const b = raster.current.clientWidth / 7;
    const sp = Math.max(0, Math.min(6, TAGE.indexOf(t.tag) + Math.round(zug.dx / b)));
    const m = Math.max(0, Math.min(23 * 60 + 45, Math.round((min(t.zeit) + (zug.dy / STUNDE) * 60) / 15) * 15));
    return { tag: TAGE[sp], zeit: uhrzeit(Math.abs(zug.dy) < 5 ? min(t.zeit) : m) };
  };

  const greif = (termin: Termin) =>
    darfAendern
      ? {
          onPointerDown: (p: PointerEvent) => {
            p.stopPropagation();
            (p.currentTarget as HTMLElement).setPointerCapture(p.pointerId);
            setZug({ id: termin.id, x: p.clientX, y: p.clientY, dx: 0, dy: 0 });
          },
          onPointerMove: (p: PointerEvent) => {
            if (zug?.id === termin.id) setZug({ ...zug, dx: p.clientX - zug.x, dy: p.clientY - zug.y });
          },
          onPointerCancel: () => setZug(null),
          onPointerUp: () => {
            if (zug?.id !== termin.id) return;
            const neu = ziel(termin);
            const bewegt = Math.hypot(zug.dx, zug.dy) > 5;
            setZug(null);
            if (!bewegt) return setEntwurf({ t: termin, tage: [termin.tag], neu: false });
            if (neu.tag !== termin.tag || neu.zeit !== termin.zeit) {
              void speichere(
                { plan: stand.plan.map((x) => (x.id === termin.id ? { ...x, ...neu, aus: undefined } : x)) },
                `Verschoben auf ${LANG[neu.tag]}, ${neu.zeit} Uhr.`,
              );
            }
          },
        }
      : {};

  const karte = (termin: Termin, breit = false) => {
    const zugehoeriger = auftrag(termin.auftrag);
    return (
      <>
        <b>{ziel(termin).zeit}</b>
        <span>{zugehoeriger?.name}</span>
        {breit && zugehoeriger && <span className="ui-neben">{auftragText(zugehoeriger, stand.raeume)}</span>}
        {!termin.an ? <em>pausiert</em> : faelltAus(termin) ? <em>fällt einmal aus</em> : null}
      </>
    );
  };

  const farbe = (t: Termin) =>
    ({ "--tf": dfarbe(ARTFARBE[auftrag(t.auftrag)?.art ?? "saugen"]) }) as React.CSSProperties;

  // Termine, die sich überschneiden, stehen nebeneinander.
  const spur = (termine: Termin[]) => {
    const ende: number[] = [];
    const spurnummern = termine.map((t) => {
      const m = min(t.zeit);
      let i = ende.findIndex((x) => x <= m);
      if (i < 0) i = ende.length;
      ende[i] = m + 55;
      return i;
    });

    return { r: spurnummern, n: Math.max(1, ende.length) };
  };

  if (!stand.auftraege.length) {
    return (
      <Karte titel="Wochenplan">
        <div className="ui-leer">
          Der Plan besteht aus Aufträgen, zum Beispiel „Küche saugen“. Lege zuerst einen an.
          {darfAendern && (
            <>
              <br />
              <button type="button" className="ui-btn haupt ui-abstand" onClick={onAuftrag}>
                Ersten Auftrag anlegen
              </button>
            </>
          )}
        </div>
      </Karte>
    );
  }

  const naechster = stand.naechster && auftrag(stand.naechster.auftrag);
  return (
    <>
      <Karte
        titel="Wochenplan"
        zusatz={
          naechster
            ? `Als Nächstes: ${naechster.name}, ${new Date(stand.naechster!.am).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })} Uhr`
            : "nichts geplant"
        }
        rechts={
          darfAendern ? (
            <button type="button" className="ui-btn haupt" onClick={() => neu(heute)}>
              Einplanen
            </button>
          ) : undefined
        }
        info={
          <>
            <p>
              Am Rechner ziehst du einen Termin auf einen anderen Tag oder eine andere Uhrzeit. Ein Klick öffnet ihn,
              ein Klick auf eine freie Stelle legt einen neuen an. Am Handy tippst du den Termin an.
            </p>
            <p>
              Ist der Roboter noch beschäftigt, fährt er den nächsten Auftrag direkt danach, höchstens drei Stunden
              später. Startet er nicht, zum Beispiel weil ein Tank leer ist, schickt FLUX eine{" "}
              <a href="#/benachrichtigungen">Benachrichtigung</a>, wenn du dort einen Kanal dafür gewählt hast.
            </p>
          </>
        }
      >
        <div className="sr-woche-raster">
          <div className="sr-stunden">
            {Array.from({ length: bis - ersteStunde + 1 }, (_, i) => (
              <span key={i} style={{ top: i * STUNDE }}>
                {ersteStunde + i}
              </span>
            ))}
          </div>
          <div>
            <div className="sr-tagkopf">
              {TAGE.map((t) => (
                <span key={t} className={t === heute ? "heute" : ""}>
                  {LANG[t]}
                </span>
              ))}
            </div>
            <div
              ref={raster}
              className="sr-raster"
              style={{ height: (bis - ersteStunde) * STUNDE, "--sh": `${STUNDE}px` } as React.CSSProperties}
            >
              {TAGE.map((tag) => {
                const termine = sortiert.filter((t) => t.tag === tag);
                const spuren = spur(termine);
                return (
                  <div
                    key={tag}
                    className={`sr-spalte${tag === heute ? " heute" : ""}`}
                    onClick={(p) => {
                      if (p.target !== p.currentTarget) return;
                      const m = Math.floor((ersteStunde * 60 + (p.nativeEvent.offsetY / STUNDE) * 60) / 30) * 30;
                      neu(tag, uhrzeit(m));
                    }}
                  >
                    {termine.map((termin, i) => (
                      <button
                        key={termin.id}
                        type="button"
                        className={`sr-termin${!termin.an || faelltAus(termin) ? " ruht" : ""}${zug?.id === termin.id ? " zieht" : ""}`}
                        style={{
                          ...farbe(termin),
                          top: ((min(termin.zeit) - ersteStunde * 60) / 60) * STUNDE,
                          left: `${(spuren.r[i] / spuren.n) * 100}%`,
                          width: `calc(${100 / spuren.n}% - 3px)`,
                          ...(zug?.id === termin.id ? { transform: `translate(${zug.dx}px, ${zug.dy}px)` } : {}),
                        }}
                        title={auftrag(termin.auftrag) && auftragText(auftrag(termin.auftrag)!, stand.raeume)}
                        {...greif(termin)}
                        onKeyDown={(p) => {
                          if (p.key === "Enter" && darfAendern)
                            setEntwurf({ t: termin, tage: [termin.tag], neu: false });
                        }}
                      >
                        {karte(termin)}
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <div className="sr-woche-liste">
          {TAGE.map((tag) => {
            const termine = sortiert.filter((t) => t.tag === tag);
            return (
              <section key={tag}>
                <h4 className={tag === heute ? "heute" : ""}>
                  {LANG[tag]}
                  {tag === heute && " (heute)"}
                  {darfAendern && (
                    <button
                      type="button"
                      className="sr-link"
                      aria-label={`Am ${LANG[tag]} einplanen`}
                      onClick={() => neu(tag)}
                    >
                      + Einplanen
                    </button>
                  )}
                </h4>
                {termine.map((termin) => (
                  <button
                    key={termin.id}
                    type="button"
                    disabled={!darfAendern}
                    className={`sr-termin${!termin.an || faelltAus(termin) ? " ruht" : ""}`}
                    style={farbe(termin)}
                    onClick={() => setEntwurf({ t: termin, tage: [termin.tag], neu: false })}
                  >
                    {karte(termin, true)}
                  </button>
                ))}
                {!termine.length && <p className="ui-neben">frei</p>}
              </section>
            );
          })}
        </div>
        {darfAendern && (
          <div className="ui-abstand">
            <Haken
              aktiv={!stand.imUrlaub}
              label="Im Urlaub aussetzen, solange der Urlaubsmodus läuft"
              onChange={(v) => void speichere({ imUrlaub: !v }, "Gespeichert.")}
            />
          </div>
        )}
      </Karte>
      {entwurf && <TerminDialog entwurf={entwurf} setE={setEntwurf} stand={stand} speichere={speichere} />}
    </>
  );
}

// Termin anlegen, ändern, verschieben, einmal ausfallen lassen oder löschen.
function TerminDialog({
  entwurf,
  setE,
  stand,
  speichere,
}: {
  entwurf: Entwurf;
  setE: (e: Entwurf | null) => void;
  stand: Stand;
  speichere: (p: Partial<Pick<Stand, "plan">>, text: string) => Promise<boolean>;
}) {
  const { t: termin } = entwurf;
  const set = (p: Partial<Termin>) => setE({ ...entwurf, t: { ...termin, ...p } });
  const zugehoeriger = stand.auftraege.find((x) => x.id === termin.auftrag);
  const rest = stand.plan.filter((x) => x.id !== termin.id);
  const fertig = async () => {
    const neue = entwurf.tage.map((tag, i): Termin => ({
      ...termin,
      tag,
      id: i ? neueKennung() : termin.id,
      ...(tag !== stand.plan.find((x) => x.id === termin.id)?.tag ? { aus: undefined } : {}),
    }));

    if (await speichere({ plan: [...rest, ...neue] }, entwurf.neu ? "Eingeplant." : "Termin geändert.")) setE(null);
  };

  return (
    <Dialog
      titel={entwurf.neu ? "Reinigung einplanen" : "Termin ändern"}
      onZu={() => setE(null)}
      fuss={
        <>
          {!entwurf.neu && (
            <button
              type="button"
              className="ui-btn sr-links"
              onClick={async () => {
                if (await speichere({ plan: rest }, "Termin gelöscht.")) setE(null);
              }}
            >
              Löschen
            </button>
          )}
          <button type="button" className="ui-btn" onClick={() => setE(null)}>
            Abbrechen
          </button>
          <button
            type="button"
            className="ui-btn haupt"
            disabled={!zugehoeriger || !entwurf.tage.length || !termin.zeit}
            onClick={() => void fertig()}
          >
            Speichern
          </button>
        </>
      }
    >
      <Formular>
        <WahlFeld
          label="Auftrag"
          breit
          wert={termin.auftrag}
          onChange={(auftrag) => set({ auftrag })}
          optionen={stand.auftraege.map((x): [string, string] => [x.id, x.name])}
        />
      </Formular>
      {zugehoeriger && <p className="ui-neben">{auftragText(zugehoeriger, stand.raeume)}</p>}
      <div className="sr-dialog-art">
        <Mehrfach
          label="Wochentage"
          optionen={TAGE.map((v) => ({ v, l: KURZ[v] }))}
          istGewaehlt={(v) => entwurf.tage.includes(v)}
          onToggle={(v) =>
            setE({
              ...entwurf,
              tage:
                !entwurf.neu && entwurf.tage.length === 1 && !entwurf.tage.includes(v)
                  ? [v]
                  : entwurf.tage.includes(v)
                    ? entwurf.tage.filter((x) => x !== v)
                    : [...entwurf.tage, v],
            })
          }
        />
      </div>
      <Formular eng>
        <DatumFeld label="Uhrzeit" art="time" wert={termin.zeit} onChange={(zeit) => set({ zeit })} />
      </Formular>
      {!entwurf.neu && (
        <>
          <Haken aktiv={termin.an} label="Termin ist aktiv" onChange={(an) => set({ an })} />
          <Haken
            aktiv={faelltAus(termin)}
            label={`Nur am ${new Date(`${naechsterTag(termin)}T12:00`).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })} ausfallen lassen`}
            onChange={(v) => set({ aus: v ? naechsterTag(termin) : undefined })}
          />
        </>
      )}
    </Dialog>
  );
}
