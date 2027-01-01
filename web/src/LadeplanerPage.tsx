// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Ladeplaner" (Mobilität): plant das günstigste Schnellladen über mehrere
// Tage. Eingaben in LadeplanerAngaben, Ergebnis in LadeplanerPlan, Rechnung im
// Server. Szenarien werden bei jeder Änderung im Server gespeichert.
import { useCallback, useEffect, useRef, useState } from "react";
import { Hinweisbox, Karte, Meldung, Seite, Umschalter, type Rueckmeldung } from "./ui/Bausteine";
import { TextFeld, WahlFeld } from "./ui/Formular";
import { LadeplanerAngaben } from "./LadeplanerAngaben";
import { LadeplanerPlan } from "./LadeplanerPlan";
import { DEFAULT, EMBED, FARBEN, LEER, eur, migrate, migrateBook, uid } from "./ladeplanerDaten";
import { sende } from "./wpSteuerung";
import { darf } from "./rechte";

const kopie = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const breitGenug = () => window.matchMedia("(min-width: 1150px)").matches;

export function LadeplanerPage() {
  const [book, setBook] = useState<any | null>(null);
  const [ladefehler, setLadefehler] = useState(false);
  const [r, setR] = useState<any | null>(null);
  const [rechnet, setRechnet] = useState(false);
  const [fehler, setFehler] = useState("");
  const [kosten, setKosten] = useState<Record<string, number>>({});
  const [teil, setTeil] = useState<"plan" | "angaben">("plan");
  const [breit, setBreit] = useState(breitGenug);
  const [name, setName] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  const [verlauf, setVerlauf] = useState<string[]>([]);
  const letzte = useRef(0);
  const geaendert = useRef(false);
  const anfrage = useRef(0);
  const offen = useRef<any>(null);
  const sc = book?.list.find((z: any) => z.id === book.cur);
  const st = sc?.st;

  useEffect(() => {
    const q = window.matchMedia("(min-width: 1150px)");
    const f = () => setBreit(q.matches);
    q.addEventListener("change", f);
    return () => q.removeEventListener("change", f);
  }, []);

  // Schlägt das Laden fehl, wird NICHT das Beispiel gezeigt: Eine Änderung daran
  // würde sonst die gespeicherten Szenarien überschreiben.
  const lade = useCallback(() => {
    setLadefehler(false);
    fetch("api/ladeplaner/config")
      .then((x) => x.json())
      .then((j) => {
        if (!j?.ok) throw new Error();
        setBook(migrateBook(j.book ?? kopie(EMBED)));
      })
      .catch(() => setLadefehler(true));
  }, []);

  useEffect(lade, [lade]);

  const stKey = st ? JSON.stringify(st) : "";
  useEffect(() => {
    if (!st) return;
    const nr = ++anfrage.current;
    setRechnet(true);
    const t = setTimeout(async () => {
      const j = (await sende("api/ladeplaner/solve", { st })) as any;
      if (nr !== anfrage.current) return;
      setRechnet(false);
      setFehler(j.ok ? "" : j.error || "unbekannter Fehler");
      if (j.ok) {
        setR(j.r ?? {});
        if (typeof j.r?.cash === "number" && !j.r.empty && !j.r.infeasible) {
          setKosten((k) => ({ ...k, [sc.id]: j.r.cash }));
        }
      }
    }, 300);

    return () => clearTimeout(t);
  }, [stKey, sc?.id]);

  // Speichern kurz nach der letzten Änderung, beim Verlassen der Seite sofort.
  const speichere = useCallback(async (b: any) => {
    offen.current = null;
    const j = await sende("api/ladeplaner/config", { book: b });
    if (!j.ok) setM({ ok: false, text: `Nicht gespeichert: ${j.error}` });
  }, []);

  useEffect(() => {
    if (!book || !geaendert.current || !darf("verwalten")) return;
    offen.current = book;
    const t = setTimeout(() => speichere(book), 700);
    return () => clearTimeout(t);
  }, [book, speichere]);

  useEffect(() => {
    const f = () => {
      if (offen.current) {
        fetch("api/ladeplaner/config", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ book: offen.current }),
          keepalive: true,
        }).catch(() => {});

        offen.current = null;
      }
    };

    window.addEventListener("pagehide", f);
    return () => {
      window.removeEventListener("pagehide", f);
      f();
    };
  }, []);

  const aendere = (fn: (b: any) => void) => {
    geaendert.current = true;
    setBook((p: any) => {
      const b = kopie(p);
      fn(b);
      b.t = Date.now();
      return b;
    });
  };

  const aktiv = (b: any) => b.list.find((z: any) => z.id === b.cur);
  // Rückgängig: schnelles Tippen zählt als ein Schritt.
  const edit = (fn: (s: any) => void) => {
    const jetzt = Date.now();
    if (st && jetzt - letzte.current > 800) {
      const alt = JSON.stringify(st);
      setVerlauf((v) => [...v.slice(-59), alt]);
    }
    letzte.current = jetzt;
    aendere((b) => fn(aktiv(b).st));
  };

  const undo = () => {
    const alt = verlauf[verlauf.length - 1];
    if (!alt) return;
    setVerlauf(verlauf.slice(0, -1));
    letzte.current = 0;
    aendere((b) => {
      aktiv(b).st = migrate(JSON.parse(alt));
    });
  };

  const wechsel = (fn: (b: any) => void) => {
    setVerlauf([]);
    setR(null);
    setName(null);
    letzte.current = 0;
    aendere(fn);
  };

  const anlegen = (titel: string, s: any) => {
    const id = uid("sc");
    wechsel((b) => {
      b.list.push({ id, name: titel, st: s });
      b.cur = id;
    });
  };

  const info = (
    <>
      <p>
        Der Ladeplaner sucht für deine Fahrten die Ladestopps, die am wenigsten eigenes Geld kosten. Er berücksichtigt
        Tarife, Abos, Aktionen und Guthaben.
      </p>
      <p>
        Jede Änderung wird gespeichert und neu berechnet. Für unterschiedliche Reisen oder Tarife kannst du mehrere
        Szenarien anlegen.
      </p>
    </>
  );

  if (!st) {
    return (
      <Seite titel="Ladeplaner" info={info}>
        {ladefehler ? (
          <Hinweisbox art="fehler">
            Die gespeicherten Szenarien konnten nicht geladen werden.{" "}
            <button type="button" className="ui-btn" onClick={lade}>
              Erneut versuchen
            </button>
          </Hinweisbox>
        ) : (
          <Karte>
            <div className="ui-leer">Szenarien werden geladen …</div>
          </Karte>
        )}
      </Seite>
    );
  }

  const farbe = (id: string) =>
    FARBEN[
      Math.max(
        0,
        st.providers.findIndex((p: any) => p.id === id),
      ) % FARBEN.length
    ];

  const anbieter = (id: string) => st.providers.find((p: any) => p.id === id)?.name || "unbekannt";
  // Geplante, noch nicht erledigte Stopps eines Tages als Vorlage für „geladen".
  const geplant = (d: any): any[] => {
    if (rechnet || fehler) return [];
    return (r?.days?.find((z: any) => z.d.id === d.id)?.legs ?? [])
      .filter((l: any) => !l.fixed)
      .flatMap((l: any) => {
        const g = l.crs.filter((z: any) => z.c.kind === "voucher").reduce((t: number, z: any) => t + (z.k || 0), 0);
        const pool = l.crs.find((z: any) => z.c.kind !== "voucher");
        const vch = l.crs.find((z: any) => z.c.kind === "voucher");
        const bonus = l.rew[0];
        return l.sessions.map((s: any, i: number) => {
          const c = i < g && vch ? vch.c : pool?.c;
          return {
            provider: l.p.id,
            kwh: Math.round(s.kwh * 10) / 10,
            price: l.abo?.length ? Math.round(l.pr * 10000) / 10000 : "",
            credit: c ? (c.synthetic ? `bonus:${c.synthetic}` : c.id) : bonus ? `bonus:${bonus.a.id}` : "",
            amt: "",
            action: s.act?.id || "",
          };
        });
      });
  };

  const erledigt = (id: string) => {
    const d = st.demands.find((x: any) => x.id === id);
    const p = d ? geplant(d) : [];
    if (!p.length) return;
    edit((s) => {
      const x = s.demands.find((y: any) => y.id === id);
      (x.done ||= []).push(...p);
      x.planRest = false;
    });

    setM({ ok: true, text: "Als geladen eingetragen. Unter „Angaben“ kannst du es anpassen oder rückgängig machen." });
  };

  const umbenennen = () => {
    const v = (name ?? "").trim();
    if (v && v !== sc.name) {
      aendere((b) => {
        aktiv(b).name = v;
      });
    }

    setName(null);
  };

  const einfuegen = () => {
    try {
      const n = JSON.parse(text);
      if (!Array.isArray(n.demands) || !Array.isArray(n.providers)) throw new Error();
      n.credits ??= [];
      n.actions ??= [];
      anlegen("Eingefügt", migrate(n));
      setText("");
      setM({ ok: true, text: "Als neues Szenario angelegt." });
    } catch {
      setM({ ok: false, text: "Das ist keine gültige Konfiguration." });
    }
  };

  const plan = (
    <LadeplanerPlan r={r} rechnet={rechnet} fehler={fehler} farbe={farbe} name={anbieter} erledigt={erledigt} />
  );

  const angaben = (
    <div className="ui-stapel">
      <LadeplanerAngaben
        key={sc.id}
        st={st}
        edit={edit}
        farbe={farbe}
        name={anbieter}
        geplant={geplant}
        undo={verlauf.length ? undo : undefined}
      />
      <details className="ui-karte ui-klapp">
        <summary>Szenario weitergeben oder einfügen</summary>
        <p className="ui-neben">
          Zum Sichern oder Weitergeben kopierst du das Szenario als Text. Eingefügter Text wird immer ein neues
          Szenario.
        </p>
        <textarea
          className="ui-eingabe"
          aria-label="Konfiguration als Text"
          style={{ width: "100%", minHeight: 90, height: "auto", boxSizing: "border-box", padding: 8 }}
          spellCheck={false}
          value={text}
          placeholder="Konfiguration hier einfügen"
          onChange={(e) => setText(e.target.value)}
        />
        <div className="ui-reihe" style={{ marginTop: 8 }}>
          <button
            type="button"
            className="ui-btn"
            onClick={() => {
              const t = JSON.stringify(st);
              const hand = () => {
                setText(t);
                setM({
                  ok: false,
                  text: "Kopieren ist hier gesperrt. Der Text steht im Feld und lässt sich dort markieren.",
                });
              };

              if (!navigator.clipboard) {
                hand();
              } else {
                navigator.clipboard
                  .writeText(t)
                  .then(() => setM({ ok: true, text: "In die Zwischenablage kopiert." }), hand);
              }
            }}
          >
            Kopieren
          </button>
          <button type="button" className="ui-btn" disabled={!text.trim()} onClick={einfuegen}>
            Als Szenario einfügen
          </button>
          <button type="button" className="ui-btn" onClick={() => anlegen("Beispiel", migrate(DEFAULT()))}>
            Beispiel anlegen
          </button>
        </div>
      </details>
    </div>
  );

  return (
    <Seite
      titel="Ladeplaner"
      info={info}
      aktionen={
        breit ? undefined : (
          <Umschalter
            label="Ansicht"
            optionen={[
              { v: "plan", l: "Plan" },
              { v: "angaben", l: "Angaben" },
            ]}
            wert={teil}
            onChange={(v) => setTeil(v as "plan" | "angaben")}
          />
        )
      }
    >
      <Karte>
        <div className="lp-szenario">
          {name == null ? (
            <WahlFeld
              label="Szenario"
              wert={book.cur as string}
              onChange={(id) =>
                wechsel((b) => {
                  b.cur = id;
                })
              }
              optionen={book.list.map(
                (z: any) =>
                  [z.id, kosten[z.id] != null ? `${z.name} (${eur(kosten[z.id])})` : z.name] as [string, string],
              )}
            />
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                umbenennen();
              }}
            >
              <TextFeld label="Name des Szenarios" wert={name} onChange={setName} />
            </form>
          )}
          {name != null ? (
            <div className="ui-reihe">
              <button type="button" className="ui-btn haupt" onClick={umbenennen}>
                Übernehmen
              </button>
              <button type="button" className="ui-btn" onClick={() => setName(null)}>
                Abbrechen
              </button>
            </div>
          ) : (
            <div className="ui-reihe">
              <button type="button" className="ui-btn" onClick={() => setName(sc.name)}>
                Umbenennen
              </button>
              <button type="button" className="ui-btn" onClick={() => anlegen(`${sc.name} (Kopie)`, kopie(st))}>
                Kopieren
              </button>
              <button
                type="button"
                className="ui-btn"
                onClick={() => {
                  anlegen(`Szenario ${book.list.length + 1}`, LEER());
                  setTeil("angaben");
                }}
              >
                Neu
              </button>
              {book.list.length > 1 && (
                <button
                  type="button"
                  className="ui-btn gefahr"
                  onClick={() => {
                    if (window.confirm(`Szenario „${sc.name}“ löschen? Das lässt sich nicht rückgängig machen.`)) {
                      wechsel((b) => {
                        b.list = b.list.filter((z: any) => z.id !== b.cur);
                        b.cur = b.list[0].id;
                      });
                    }
                  }}
                >
                  Löschen
                </button>
              )}
            </div>
          )}
        </div>
      </Karte>
      {breit ? (
        <div className="lp-teilung">
          {angaben}
          {plan}
        </div>
      ) : teil === "plan" ? (
        plan
      ) : (
        angaben
      )}
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
