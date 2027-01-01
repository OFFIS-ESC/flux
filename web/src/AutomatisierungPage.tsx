// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Automatisierung“: Regeln anlegen, ordnen, ein- und ausschalten und bearbeiten.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Aktionen, Bedingungen } from "./RegelEditor";
import {
  aFehlt,
  aSatz,
  alleBedingungen,
  bFehlt,
  gSatz,
  kopiere,
  neueRegel,
  uid,
  useRegelDaten,
  type Daten,
  type Regel,
} from "./regelModell";
import { Hinweisbox, Karte, Klappzeile, Meldung, Schalter, Seite, Symbol, type Rueckmeldung } from "./ui/Bausteine";
import { SpeicherLeiste } from "./ui/entwurf";
import { DatumFeld, Feld, Formular, GeheimFeld, TextFeld, WahlFeld } from "./ui/Formular";
import { sende } from "./wpSteuerung";
import { useDirekt } from "./useVersion";

interface Lauf {
  active?: boolean;
  conditionStatus?: Record<string, boolean>;
  actionStatus?: Record<string, boolean | null>;
}

interface Gruppe {
  id: string;
  name: string;
}

interface Stand {
  regeln: Regel[];
  gruppen: Gruppe[];
}

interface Eintrag {
  ts: string;
  ruleId: string;
  ruleName: string;
  event: string;
  result: string;
}

const hole = async (u: string) => {
  const r = await fetch(u);
  const j = await r.json();
  if (!r.ok || !Array.isArray(j)) throw new Error();
  return j;
};

const trenne = (l: any[]): { regeln: Regel[]; lauf: Record<string, Lauf> } => ({
  regeln: l.map(({ active, conditionStatus, actionStatus, ...r }) => r as Regel),
  lauf: Object.fromEntries(l.map((r) => [r.id, r])),
});

const zwei = (n: number) => String(n).padStart(2, "0");

const lokal = (iso?: string | null) => {
  if (!iso) return ["", ""];
  const d = new Date(iso);
  return [
    `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`,
    `${zwei(d.getHours())}:${zwei(d.getMinutes())}`,
  ];
};

// Was an einer Regel auffällt, in Worten für den Nutzer.
function hinweise(r: Regel, d: Daten): string[] {
  const h: string[] = [];
  const on = r.onActions ?? [];
  const off = r.offActions ?? [];
  if (
    [...alleBedingungen(r.onWhen), ...alleBedingungen(r.offWhen)].some((c) => bFehlt(c, d)) ||
    on.some((a) => aFehlt(a, d, "on")) ||
    off.some((a) => aFehlt(a, d, "off"))
  ) {
    h.push("Bei einer Bedingung oder Aktion fehlt eine Angabe.");
  }

  if (on.some((a) => a.type === "timer") && !alleBedingungen(r.offWhen).some((c) => c.kind === "timerElapsed")) {
    h.push(
      "Die Laufzeit ist nur vermerkt. Damit die Regel danach endet, füge unter „Endet, wenn“ die Bedingung „Regel läuft seit“ hinzu.",
    );
  }

  if (
    off.length > 0 &&
    alleBedingungen(r.offWhen).length === 0 &&
    (alleBedingungen(r.onWhen).length > 0 ||
      !on.some((a) => ["switch", "ctfade", "ctnoac", "ctnoacdis"].includes(a.type)))
  ) {
    h.push("Die Aktionen am Ende werden nie ausgeführt, weil keine Bedingung für das Ende angegeben ist.");
  }

  return h;
}

function RegelDetail({
  r,
  set,
  d,
  lauf,
  unveraendert,
  gruppen,
  onWeg,
  onKopie,
  onHoch,
  onRunter,
  onStart,
}: {
  r: Regel;
  set: (p: Partial<Regel>) => void;
  d: Daten;
  lauf?: Lauf;
  unveraendert: boolean;
  gruppen: Gruppe[];
  onWeg: () => void;
  onKopie: () => void;
  onHoch?: () => void;
  onRunter?: () => void;
  onStart: (start: boolean) => void;
}) {
  const [tag, zeit] = lokal(r.expiresAt);
  const ablauf = (t: string, z: string) =>
    set({ expiresAt: t ? new Date(`${t}T${z || "23:59"}:00`).toISOString() : null });
  const einmal = alleBedingungen(r.offWhen).length === 0;
  const st = unveraendert ? lauf : undefined;
  const daten = useMemo(() => ({ ...d, regeln: d.regeln.filter(([v]) => v !== r.id) }), [d, r.id]);
  return (
    <>
      {hinweise(r, d).map((h) => (
        <Hinweisbox key={h}>{h}</Hinweisbox>
      ))}
      <div className="ui-reihe" style={{ margin: "4px 0 10px" }}>
        <button type="button" className="ui-btn" disabled={!unveraendert} onClick={() => onStart(!lauf?.active)}>
          {lauf?.active ? "Jetzt beenden" : "Jetzt ausführen"}
        </button>
        <span className="ui-neben" style={{ flex: "1 1 180px" }}>
          {!unveraendert
            ? "erst speichern, dann ausführen"
            : lauf?.active
              ? "Die Regel läuft gerade."
              : "unabhängig von den Bedingungen"}
        </span>
      </div>
      <Formular>
        <TextFeld label="Name" breit wert={r.name} onChange={(name) => set({ name })} />
        <WahlFeld
          label="Gruppe"
          wert={r.groupId && gruppen.some((g) => g.id === r.groupId) ? r.groupId : ""}
          optionen={[["", "ohne Gruppe"], ...gruppen.map((g) => [g.id, g.name] as [string, string])]}
          onChange={(v) => set({ groupId: v || undefined })}
        />
      </Formular>
      <h4 className="ui-zwischentitel">Startet, wenn</h4>
      <Bedingungen
        g={r.onWhen}
        d={daten}
        status={unveraendert ? lauf?.conditionStatus : undefined}
        leer="Keine Bedingung: Die Regel startet nur von Hand, über eine Kachel oder von außen."
        onChange={(onWhen) => set({ onWhen })}
      />
      <h4 className="ui-zwischentitel">Dann</h4>
      <Aktionen
        l={r.onActions ?? []}
        d={daten}
        phase="on"
        status={st?.actionStatus}
        leer="Keine Aktion."
        onChange={(onActions) => set({ onActions })}
      />
      <h4 className="ui-zwischentitel">Endet, wenn</h4>
      <Bedingungen
        g={r.offWhen}
        d={daten}
        status={unveraendert ? lauf?.conditionStatus : undefined}
        leer="Keine Bedingung: Die Aktionen werden einmal ausgeführt, sobald die Startbedingung eintritt."
        onChange={(offWhen) => set({ offWhen })}
      />
      <h4 className="ui-zwischentitel">Am Ende</h4>
      <Aktionen
        l={r.offActions ?? []}
        d={daten}
        phase="off"
        status={st?.actionStatus}
        leer={
          einmal
            ? "Keine Aktion."
            : "Keine Aktion. Eingeschaltete Geräte bleiben an, wenn du sie hier nicht ausschaltest."
        }
        onChange={(offActions) => set({ offActions })}
      />
      <details className="qu-mehr" open={!!r.expiresAt || undefined}>
        <summary>
          Befristen
          {r.expiresAt
            ? ` (bis ${new Date(r.expiresAt).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })})`
            : ""}
        </summary>
        <p className="ui-neben">Ab diesem Zeitpunkt schaltet FLUX die Regel ab.</p>
        <Formular eng>
          <DatumFeld label="Letzter Tag" wert={tag} onChange={(v) => ablauf(v, zeit)} />
          <DatumFeld art="time" label="Uhrzeit" wert={zeit} disabled={!tag} onChange={(v) => ablauf(tag, v)} />
        </Formular>
        {r.expiresAt && (
          <button type="button" className="ui-btn" style={{ marginTop: 8 }} onClick={() => set({ expiresAt: null })}>
            Befristung aufheben
          </button>
        )}
      </details>
      <div className="ui-reihe" style={{ marginTop: 14 }}>
        <button
          type="button"
          className="ui-btn ui-btn-quad"
          aria-label="Regel nach oben"
          disabled={!onHoch}
          onClick={onHoch}
        >
          <Symbol name="hoch" groesse={16} />
        </button>
        <button
          type="button"
          className="ui-btn ui-btn-quad"
          aria-label="Regel nach unten"
          disabled={!onRunter}
          onClick={onRunter}
        >
          <Symbol name="runter" groesse={16} />
        </button>
        <button type="button" className="ui-btn" onClick={onKopie}>
          Kopieren
        </button>
        <button type="button" className="ui-btn gefahr" onClick={onWeg}>
          Regel löschen
        </button>
      </div>
    </>
  );
}

function VonAussen({ regeln, melde }: { regeln: Regel[]; melde: (m: Rueckmeldung) => void }) {
  const [auf, setAuf] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [gespeichert, setGespeichert] = useState("");
  const [id, setId] = useState("");
  useEffect(() => {
    if (auf && token == null) {
      fetch("api/trigger/token")
        .then((r) => r.json())
        .then((j) => {
          if (j.ok) {
            setToken(j.token ?? "");
            setGespeichert(j.token ?? "");
          }
        })
        .catch(() => {});
    }
  }, [auf, token]);

  const r = regeln.find((x) => x.id === id) ?? regeln[0];
  const doppelt = r && regeln.filter((x) => x.name.trim().toLowerCase() === r.name.trim().toLowerCase()).length > 1;
  const direkt = useDirekt();
  const url = `${direkt}/api/trigger?name=${encodeURIComponent(r?.name ?? "")}${gespeichert ? "&token=" : ""}`;
  return (
    <details className="ui-karte ui-klapp" onToggle={(e) => setAuf(e.currentTarget.open)}>
      <summary>Regeln von außen starten</summary>
      <p className="ui-neben">
        Ein Taster, ein Kurzbefehl am iPhone oder Node-RED startet eine Regel, indem er ihre Adresse aufruft. Mit{" "}
        <code>&start=false</code> am Ende wird sie beendet.
      </p>
      {r && (
        <>
          <Formular>
            <WahlFeld label="Regel" wert={r.id} optionen={regeln.map((x) => [x.id, x.name])} onChange={setId} />
          </Formular>
          <Feld label="Adresse">
            <code className="ui-code">
              {url}
              {gespeichert && "…"}
            </code>
          </Feld>
          {doppelt && <Hinweisbox>Mehrere Regeln heißen so. Gestartet wird immer die erste.</Hinweisbox>}
          <button
            type="button"
            className="ui-btn"
            style={{ margin: "8px 0" }}
            disabled={!navigator.clipboard}
            onClick={() =>
              navigator.clipboard.writeText(url + encodeURIComponent(gespeichert)).then(
                () => melde({ ok: true, text: "Adresse kopiert." }),
                () => melde({ ok: false, text: "Kopieren ist hier gesperrt." }),
              )
            }
          >
            Adresse kopieren
          </button>
        </>
      )}
      <p className="ui-neben">
        Geräte am MQTT-Broker von FLUX senden stattdessen an <code>flux/regel/start</code> die Nachricht{" "}
        <code>{JSON.stringify({ regel: r?.name ?? "Name", start: true })}</code>. Mit eigenem Zugang am Broker brauchen
        sie kein Token.
      </p>
      {token != null && (
        <div className="ui-reihe" style={{ alignItems: "end" }}>
          <div style={{ flex: "1 1 200px", minWidth: 0 }}>
            <GeheimFeld
              label="Kennwort in der Adresse (Token)"
              wert={token}
              platzhalter="leer: ohne Schutz"
              onChange={setToken}
            />
          </div>
          {token !== gespeichert && (
            <button
              type="button"
              className="ui-btn haupt"
              onClick={async () => {
                const j = await sende("api/trigger/token", { token });
                if (j.ok) {
                  setGespeichert(token.trim());
                  setToken(token.trim());
                }
                melde(
                  j.ok
                    ? { ok: true, text: "Token gespeichert. Bereits eingerichtete Geräte brauchen die neue Adresse." }
                    : { ok: false, text: `Nicht gespeichert: ${j.error}` },
                );
              }}
            >
              Token speichern
            </button>
          )}
        </div>
      )}
    </details>
  );
}

export function AutomatisierungPage() {
  const [stand, setStand] = useState<Stand | null>(null);
  const [entwurf, setEntwurf] = useState<Stand | null>(null); // null = nichts geändert
  const [lauf, setLauf] = useState<Record<string, Lauf>>({});
  const [fehler, setFehler] = useState(false);
  const [log, setLog] = useState<Eintrag[] | null>(null);
  const [mehr, setMehr] = useState(10);
  const [neu, setNeu] = useState("");
  const [busy, setBusy] = useState(false);
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);

  // Schlägt das Laden fehl, bleibt die Seite gesperrt, damit Speichern nicht alle
  // Regeln durch eine leere Liste ersetzt.
  const lade = useCallback(async () => {
    setFehler(false);
    try {
      const [r, g] = await Promise.all([hole("api/rules"), hole("api/rule-groups")]);
      const t = trenne(r);
      setStand({ regeln: t.regeln, gruppen: g });
      setLauf(t.lauf);
    } catch {
      setFehler(true);
    }
  }, []);

  const ladeLauf = useCallback(() => {
    hole("api/rules")
      .then((r) => setLauf(trenne(r).lauf))
      .catch(() => {});
    hole("api/rules/log?limit=50")
      .then(setLog)
      .catch(() => setLog((l) => l ?? []));
  }, []);

  useEffect(() => {
    lade();
    ladeLauf();
    const t = setInterval(ladeLauf, 5000);
    return () => clearInterval(t);
  }, [lade, ladeLauf]);

  const { regeln, gruppen } = entwurf ?? stand ?? { regeln: [], gruppen: [] };
  const namen = regeln.map((r) => `${r.id}\n${r.name}`).join("\t");
  const d = useRegelDaten(useMemo(() => regeln.map((r) => [r.id, r.name] as [string, string]), [namen]));
  const aendere = (p: Partial<Stand>) => setEntwurf({ regeln, gruppen, ...p });
  const setze = (id: string, p: Partial<Regel>) =>
    setEntwurf((e) => {
      const b = e ?? stand!;
      return { ...b, regeln: b.regeln.map((r) => (r.id === id ? { ...r, ...p } : r)) };
    });

  const gruppeVon = (r: Regel) => (gruppen.some((g) => g.id === r.groupId) ? r.groupId! : "");
  const verschiebe = (r: Regel, ziel: Regel) => {
    const l = [...regeln];
    const a = l.indexOf(r);
    const b = l.indexOf(ziel);
    [l[a], l[b]] = [l[b], l[a]];
    aendere({ regeln: l });
  };

  const anlegen = (r: Regel, nach?: Regel) => {
    const l = [...regeln];
    l.splice(nach ? l.indexOf(nach) + 1 : l.length, 0, r);
    setNeu(r.id);
    aendere({ regeln: l });
  };

  const loeschen = (r: Regel) => {
    const nutzer = regeln.filter(
      (x) =>
        x.id !== r.id && [...alleBedingungen(x.onWhen), ...alleBedingungen(x.offWhen)].some((c) => c.ruleId === r.id),
    );
    if (
      window.confirm(
        `Regel „${r.name}“ löschen?${nutzer.length ? ` Sie wird noch verwendet von: ${nutzer.map((x) => x.name).join(", ")}.` : ""}`,
      )
    ) {
      aendere({ regeln: regeln.filter((x) => x.id !== r.id) });
    }
  };

  const starte = async (r: Regel, start: boolean) => {
    const j = await sende(`api/rules/${r.id}/trigger`, { start });
    setM(
      j.ok
        ? { ok: true, text: `„${r.name}“ ${start ? "ausgeführt" : "beendet"}.` }
        : {
            ok: false,
            text: `„${r.name}“ wurde nicht ${start ? "ausgeführt" : "beendet"}: ${j.error ?? "unbekannter Fehler"}`,
          },
    );

    ladeLauf();
  };

  const speichern = async () => {
    if (!entwurf || !stand) return;
    setBusy(true);
    try {
      const jetzt = trenne(await hole("api/rules")).regeln;
      if (
        JSON.stringify(jetzt) !== JSON.stringify(stand.regeln) &&
        !window.confirm(
          "Die Regeln wurden inzwischen an anderer Stelle geändert, zum Beispiel weil eine Befristung ablief. Trotzdem speichern und diese Änderungen überschreiben?",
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

    const a = await sende("api/rule-groups", { groups: entwurf.gruppen });
    const b = a.ok ? await sende("api/rules", { rules: entwurf.regeln }) : a;
    if (b.ok) {
      setStand(entwurf);
      setEntwurf(null);
      setNeu("");
      ladeLauf();
    }

    setM(b.ok ? { ok: true, text: "Regeln gespeichert." } : { ok: false, text: `Nicht gespeichert: ${b.error}` });
    setBusy(false);
  };

  const zeile = (r: Regel, l: Regel[]) => {
    const i = l.indexOf(r);
    const alt = stand?.regeln.find((x) => x.id === r.id);
    const unveraendert = !!alt && (alt === r || JSON.stringify(alt) === JSON.stringify(r));
    const x = lauf[r.id];
    const auf = hinweise(r, d).length > 0;
    const wenn = gSatz(r.onWhen, d);
    const dann = r.onActions?.length
      ? r.onActions.map((a) => aSatz(a, d, "on")).join(", ")
      : r.offActions?.length
        ? `am Ende ${r.offActions.map((a) => aSatz(a, d, "off")).join(", ")}`
        : "";

    return (
      <Klappzeile
        key={r.id}
        auf={r.id === neu && "hin"}
        ruht={!r.enabled}
        punkt={x?.active ? "#3d9142" : "#c9d3cd"}
        name={r.name || "ohne Namen"}
        neben={
          <>
            <span className="rg-satz">
              {wenn ? `Wenn ${wenn}` : "Von Hand"}
              {dann && `: ${dann}`}
            </span>
            {auf && <span className="rg-fehlt">bitte prüfen</span>}
          </>
        }
        wert={x?.active ? "läuft" : undefined}
        rechts={<Schalter an={r.enabled} label={`${r.name} scharf`} onChange={(enabled) => setze(r.id, { enabled })} />}
      >
        <RegelDetail
          r={r}
          set={(p) => {
            if ("groupId" in p) setNeu(r.id);
            setze(r.id, p);
          }}
          d={d}
          lauf={x}
          unveraendert={unveraendert}
          gruppen={gruppen}
          onWeg={() => loeschen(r)}
          onKopie={() => anlegen(kopiere(r), r)}
          onHoch={i > 0 ? () => verschiebe(r, l[i - 1]) : undefined}
          onRunter={i < l.length - 1 ? () => verschiebe(r, l[i + 1]) : undefined}
          onStart={(s) => starte(r, s)}
        />
      </Klappzeile>
    );
  };

  const abschnitte = [...gruppen, { id: "", name: gruppen.length ? "Ohne Gruppe" : "Regeln" }]
    .map((g) => ({ g, l: regeln.filter((r) => gruppeVon(r) === g.id) }))
    .filter(({ g, l }) => g.id || l.length || !gruppen.length);
  const laufend = regeln.filter((r) => lauf[r.id]?.active).length;
  return (
    <Seite
      titel="Automatisierung"
      info={
        <>
          <p>
            Eine Regel startet, sobald ihre Bedingungen erfüllt sind, und führt dann Aktionen aus. Mit einer Bedingung
            für das Ende läuft sie weiter, bis diese eintritt. Ohne eine solche Bedingung handelt sie einmal und wartet
            auf das nächste Mal.
          </p>
          <p>
            Der Schalter rechts macht eine Regel scharf. Nur scharfe Regeln starten von selbst. Von Hand lässt sich jede
            Regel ausführen.
          </p>
          <p>
            Ein grüner Punkt vor einer Bedingung heißt: gerade erfüllt. Vor einer Aktion heißt er: Das Gerät ist schon
            in diesem Zustand.
          </p>
        </>
      }
    >
      {fehler && (
        <Hinweisbox art="fehler">
          Die Regeln konnten nicht geladen werden.{" "}
          <button type="button" className="ui-btn" onClick={lade}>
            Erneut versuchen
          </button>
        </Hinweisbox>
      )}
      {!stand ? (
        !fehler && (
          <Karte>
            <div className="ui-leer">Regeln werden geladen …</div>
          </Karte>
        )
      ) : (
        <>
          {abschnitte.map(({ g, l }) => (
            <Karte
              key={g.id || "ohne"}
              titel={g.name}
              zusatz={l.length ? String(l.length) : undefined}
              rechts={
                <button
                  type="button"
                  className="ui-btn"
                  aria-label={`Neue Regel in ${g.name}`}
                  onClick={() => anlegen(neueRegel(g.id || undefined))}
                >
                  Neue Regel
                </button>
              }
            >
              {l.length ? (
                l.map((r) => zeile(r, l))
              ) : (
                <div className="ui-neben">Noch keine Regel in dieser Gruppe.</div>
              )}
            </Karte>
          ))}
          <details className="ui-karte ui-klapp">
            <summary>Gruppen bearbeiten</summary>
            {gruppen.map((g, i) => (
              <div key={g.id} className="ui-reihe qu-zeile" style={{ flexWrap: "nowrap" }}>
                <input
                  className="ui-eingabe"
                  aria-label={`Name der Gruppe ${i + 1}`}
                  value={g.name}
                  onChange={(e) =>
                    aendere({ gruppen: gruppen.map((x) => (x.id === g.id ? { ...x, name: e.target.value } : x)) })
                  }
                />
                <button
                  type="button"
                  className="ui-btn ui-btn-quad"
                  aria-label={`${g.name} nach oben`}
                  disabled={i === 0}
                  onClick={() => {
                    const n = [...gruppen];
                    [n[i - 1], n[i]] = [n[i], n[i - 1]];
                    aendere({ gruppen: n });
                  }}
                >
                  <Symbol name="hoch" groesse={16} />
                </button>
                <button
                  type="button"
                  className="ui-btn ui-btn-quad"
                  aria-label={`Gruppe ${g.name} löschen`}
                  onClick={() => {
                    const n = regeln.filter((r) => r.groupId === g.id).length;
                    if (
                      !n ||
                      window.confirm(
                        `Gruppe „${g.name}“ löschen? Ihre ${n} Regeln bleiben erhalten und stehen dann unter „Ohne Gruppe“.`,
                      )
                    ) {
                      aendere({
                        gruppen: gruppen.filter((x) => x.id !== g.id),
                        regeln: regeln.map((r) => (r.groupId === g.id ? { ...r, groupId: undefined } : r)),
                      });
                    }
                  }}
                >
                  <Symbol name="schliessen" groesse={15} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="ui-btn"
              onClick={() => aendere({ gruppen: [...gruppen, { id: uid(), name: "Neue Gruppe" }] })}
            >
              Neue Gruppe
            </button>
          </details>
          <VonAussen regeln={stand.regeln} melde={setM} />
          <Karte
            titel="Protokoll"
            zusatz={laufend ? `${laufend} ${laufend === 1 ? "Regel läuft" : "Regeln laufen"} gerade` : undefined}
          >
            {!log ? (
              <div className="ui-leer">Wird geladen …</div>
            ) : log.length === 0 ? (
              <div className="ui-leer">Bisher wurde keine Regel ausgelöst.</div>
            ) : (
              <>
                {log.slice(0, mehr).map((e, i) => (
                  <Klappzeile
                    key={`${e.ts}-${i}`}
                    punkt={
                      /fehlgeschlagen|nicht m/i.test(e.result ?? "")
                        ? "#c62f26"
                        : e.event === "off"
                          ? "#a9b6ae"
                          : "#3d9142"
                    }
                    name={e.ruleName}
                    neben={
                      <>
                        {new Date(e.ts).toLocaleString("de-DE", {
                          weekday: "short",
                          day: "numeric",
                          month: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                        {e.result && <>, {e.result}</>}
                      </>
                    }
                    wert={e.event === "on" ? "Start" : e.event === "off" ? "Ende" : undefined}
                  />
                ))}
                {log.length > mehr && (
                  <button type="button" className="ui-btn" style={{ marginTop: 10 }} onClick={() => setMehr(50)}>
                    Ältere anzeigen
                  </button>
                )}
              </>
            )}
          </Karte>
        </>
      )}
      <SpeicherLeiste
        offen={!!entwurf}
        busy={busy}
        onSpeichern={speichern}
        onVerwerfen={() => {
          setEntwurf(null);
          setNeu("");
        }}
      />
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
