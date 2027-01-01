// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Senke „Daten für ein anderes HEMS": Broker, Topics mit zugeordneten Größen,
// eigene Formeln und die Beschreibung zum Weitergeben.

import { SystemLink } from "./systeme/gemeinsam";
import { useEffect, useState } from "react";
import { MqttZugang, type MqttFelder } from "./MqttZugang";
import { Hinweisbox, Klappzeile, Symbol } from "./ui/Bausteine";
import { Formular, Haken, TextFeld, ZahlFeld } from "./ui/Formular";
import { sende } from "./wpSteuerung";

export interface ExtHemsPublishTopic {
  topic: string;
  groessen: string[];
  retain?: boolean;
}

export interface ExtHemsFormelGroesse {
  id: string;
  name: string;
  einheit: string;
  formel: string;
}

interface Groesse {
  id: string;
  name: string;
  einheit: string;
  beschreibung: string;
}

export interface ExtHemsSink extends MqttFelder {
  id: string;
  name: string;
  mqttIntern?: boolean;
  haDiscovery?: boolean;
  haDiscoveryPrefix?: string;
  extHemsTopics?: ExtHemsPublishTopic[];
  extHemsFormeln?: ExtHemsFormelGroesse[];
  extHemsChangeThreshold?: number;
}

export function ExtHemsConfig({ sink, onChange }: { sink: ExtHemsSink; onChange: (p: Partial<ExtHemsSink>) => void }) {
  const [katalog, setKatalog] = useState<Groesse[]>([]);
  const [text, setText] = useState<string | null>(null);
  const [check, setCheck] = useState<Record<string, { ok: boolean; error?: string }>>({});
  const [neu, setNeu] = useState(-1);
  useEffect(() => {
    fetch("api/exthems/groessen")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.groessen) setKatalog(d.groessen);
      })
      .catch(() => {});
  }, []);

  const topics = sink.extHemsTopics ?? [];
  const formeln = sink.extHemsFormeln ?? [];
  const alle: Groesse[] = [
    ...katalog,
    ...formeln.map((f) => ({ id: f.id, name: f.name, einheit: f.einheit, beschreibung: `Formel: ${f.formel}` })),
  ];
  const g = (id: string) => alle.find((x) => x.id === id);
  const topic = (i: number, p: Partial<ExtHemsPublishTopic>) =>
    onChange({ extHemsTopics: topics.map((t, k) => (k === i ? { ...t, ...p } : t)) });
  const formel = (i: number, p: Partial<ExtHemsFormelGroesse>) =>
    onChange({ extHemsFormeln: formeln.map((f, k) => (k === i ? { ...f, ...p } : f)) });

  return (
    <>
      <p className="ui-neben">
        FLUX sendet ausgewählte Werte per MQTT, sobald sie sich ändern. Ein anderes Energiemanagement oder ein kleines
        Display kann sie dort abholen.
      </p>
      <h4 className="ui-zwischentitel">Broker</h4>
      <Haken
        an={sink.mqttIntern === true}
        label="Eingebauten MQTT-Broker von FLUX verwenden"
        onChange={(mqttIntern) => onChange({ mqttIntern })}
      />
      <Formular>
        {!sink.mqttIntern && <MqttZugang s={sink} set={onChange} caImmer />}
        <ZahlFeld
          label="Senden ab Änderung um"
          min={0}
          wert={sink.extHemsChangeThreshold ?? 1}
          hinweis="in der Einheit des Werts"
          onChange={(v) => {
            if (v !== "") onChange({ extHemsChangeThreshold: v });
          }}
        />
        {sink.haDiscovery && (
          <TextFeld
            label="Discovery-Präfix"
            wert={sink.haDiscoveryPrefix ?? ""}
            platzhalter="homeassistant"
            onChange={(haDiscoveryPrefix) => onChange({ haDiscoveryPrefix })}
          />
        )}
      </Formular>
      <Haken
        an={sink.haDiscovery === true}
        label={
          <>
            In Home Assistant als Gerät anlegen
            <span className="ui-neben" style={{ display: "block" }}>
              Home Assistant muss denselben Broker verwenden. Einfacher und mit allen Geräten geht es unter{" "}
              <SystemLink art="homeassistant" seite="senken">
                Andere Systeme
              </SystemLink>
              .
            </span>
          </>
        }
        onChange={(haDiscovery) => onChange({ haDiscovery })}
      />

      <h4 className="ui-zwischentitel">Topics</h4>
      {topics.length === 0 && <div className="ui-neben">Noch kein Topic angelegt.</div>}
      {topics.map((t, i) => {
        const tausch = (k: number) => {
          const n = [...t.groessen];
          [n[k - 1], n[k]] = [n[k], n[k - 1]];
          topic(i, { groessen: n });
        };

        return (
          <Klappzeile
            key={`${topics.length}-${i}`}
            auf={i === neu}
            name={t.topic || "Topic ohne Namen"}
            neben={t.groessen.map((x) => g(x)?.name ?? x).join(", ") || "noch keine Werte"}
          >
            <Formular>
              <TextFeld
                label="Topic"
                breit
                wert={t.topic}
                platzhalter="flux/hems/verfuegbar"
                onChange={(v) => topic(i, { topic: v })}
              />
            </Formular>
            <div className="ui-zwischen">Werte in dieser Reihenfolge</div>
            {t.groessen.map((id, k) => (
              <Klappzeile
                key={id}
                name={g(id)?.name ?? id}
                neben={g(id)?.beschreibung}
                wert={g(id)?.einheit}
                rechts={
                  <span className="ui-reihe" style={{ flexWrap: "nowrap" }}>
                    <button
                      type="button"
                      className="ui-btn ui-btn-quad"
                      aria-label={`${g(id)?.name ?? id} nach oben`}
                      disabled={k === 0}
                      onClick={() => tausch(k)}
                    >
                      <Symbol name="hoch" groesse={16} />
                    </button>
                    <button
                      type="button"
                      className="ui-btn ui-btn-quad"
                      aria-label={`${g(id)?.name ?? id} entfernen`}
                      onClick={() => topic(i, { groessen: t.groessen.filter((x) => x !== id) })}
                    >
                      <Symbol name="schliessen" groesse={15} />
                    </button>
                  </span>
                }
              />
            ))}
            <select
              className="ui-auswahl"
              style={{ marginTop: 8, maxWidth: "100%" }}
              aria-label="Wert hinzufügen"
              value=""
              onChange={(e) => {
                if (e.target.value) topic(i, { groessen: [...t.groessen, e.target.value] });
              }}
            >
              <option value="">Wert hinzufügen …</option>
              {alle
                .filter((x) => !t.groessen.includes(x.id))
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                    {x.einheit && ` (${x.einheit})`}
                  </option>
                ))}
            </select>
            <div>
              <Haken
                an={t.retain !== false}
                label="Letzten Wert im Broker behalten (retain)"
                onChange={(retain) => topic(i, { retain })}
              />
            </div>
            <button
              type="button"
              className="ui-btn gefahr"
              onClick={() => {
                setNeu(-1);
                onChange({ extHemsTopics: topics.filter((_, k) => k !== i) });
              }}
            >
              Topic löschen
            </button>
          </Klappzeile>
        );
      })}
      <button
        type="button"
        className="ui-btn"
        style={{ marginTop: 8 }}
        onClick={() => {
          setNeu(topics.length);
          onChange({ extHemsTopics: [...topics, { topic: "", groessen: [], retain: true }] });
        }}
      >
        Neues Topic
      </button>

      <details className="qu-mehr" open={formeln.length > 0 || undefined}>
        <summary>Eigene Werte berechnen</summary>
        <p className="ui-neben">
          Formeln verwenden die Kennungen der Werte, zum Beispiel <code>verfuegbarerUeberschuss - hausverbrauch</code>.
          Verfügbar sind: {katalog.map((x) => x.id).join(", ")}.
        </p>
        {formeln.map((f, i) => {
          const c = check[f.id];
          return (
            <div key={f.id} className="lp-teil">
              <Formular>
                <TextFeld label="Name" wert={f.name} onChange={(name) => formel(i, { name })} />
                <TextFeld label="Einheit" wert={f.einheit} onChange={(einheit) => formel(i, { einheit })} />
                <TextFeld
                  label="Formel"
                  breit
                  wert={f.formel}
                  onChange={(v) => {
                    formel(i, { formel: v });
                    setCheck(({ [f.id]: _, ...r }) => r);
                  }}
                />
              </Formular>
              {c &&
                (c.ok ? (
                  <div className="ui-gut">Formel ist gültig</div>
                ) : (
                  <Hinweisbox art="fehler">{c.error ?? "Die Formel ist ungültig"}</Hinweisbox>
                ))}
              <div className="ui-reihe" style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="ui-btn"
                  onClick={async () => {
                    const r = await sende("api/exthems/formel/check", { formel: f.formel });
                    setCheck((x) => ({ ...x, [f.id]: r }));
                  }}
                >
                  Formel prüfen
                </button>
                <button
                  type="button"
                  className="ui-btn gefahr"
                  onClick={() =>
                    onChange({
                      extHemsFormeln: formeln.filter((_, k) => k !== i),
                      extHemsTopics: topics.map((t) => ({ ...t, groessen: t.groessen.filter((x) => x !== f.id) })),
                    })
                  }
                >
                  Löschen
                </button>
              </div>
            </div>
          );
        })}
        <button
          type="button"
          className="ui-btn"
          style={{ marginTop: 8 }}
          onClick={() =>
            onChange({
              extHemsFormeln: [
                ...formeln,
                { id: `formel_${Date.now().toString(36)}`, name: "Neuer Wert", einheit: "W", formel: "" },
              ],
            })
          }
        >
          Neue Formel
        </button>
      </details>
      <details className="qu-mehr">
        <summary>Beschreibung zum Weitergeben</summary>
        <p className="ui-neben">Erklärt dem Empfänger, welches Topic welche Werte liefert.</p>
        <button
          type="button"
          className="ui-btn"
          onClick={async () => {
            const r = (await sende("api/exthems/beschreibung", { sink })) as any;
            setText(r.ok ? r.text : `Fehler: ${r.error}`);
          }}
        >
          Beschreibung erzeugen
        </button>
        {text != null && (
          <textarea
            className="ui-eingabe ui-lang"
            style={{ width: "100%", marginTop: 8 }}
            aria-label="Beschreibung"
            rows={12}
            readOnly
            value={text}
            onFocus={(e) => e.currentTarget.select()}
          />
        )}
      </details>
    </>
  );
}
