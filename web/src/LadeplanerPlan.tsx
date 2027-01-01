// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ergebnis der Optimierung: was zu zahlen ist, wo an welchem Tag geladen wird und
// was mit Guthaben und Aktionen passiert.

import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Klappzeile, Punkt } from "./ui/Bausteine";
import { isoLokal } from "./ui/zeitraum";
import { ct, dlang, dtag, eur, kw } from "./ladeplanerDaten";

interface Props {
  r: any;
  rechnet: boolean;
  fehler: string;
  farbe: (id: string) => string;
  name: (id: string) => string;
  erledigt: (id: string) => void;
}

const TEILE = [
  ["#2c4a57", "eingesetzt"],
  ["#c62f26", "verfällt"],
  ["#b4c1b8", "bleibt übrig"],
] as const;

const Anteile = ({ w }: { w: number[] }) => {
  const s = w.reduce((a, v) => a + v, 0) || 1;
  return (
    <span className="lp-anteile" aria-hidden="true">
      {w.map((v, i) => (
        <i key={i} style={{ width: `${(v / s) * 100}%`, background: TEILE[i][0] }} />
      ))}
    </span>
  );
};

const guthaben = (z: any) =>
  [`${eur(z.used)} eingesetzt`, z.lost > 0.005 && `${eur(z.lost)} verfällt`, z.keep > 0.005 && `${eur(z.keep)} übrig`]
    .filter(Boolean)
    .join(", ");

function Stopp({ l, farbe }: { l: any; farbe: string }) {
  return (
    <div className="lp-stopp">
      <div className="lp-stopp-kopf">
        <strong>
          <Punkt farbe={farbe} />
          {l.p.name}
        </strong>
        <span>
          {l.pay < l.gross - 0.005 && <s>{eur(l.gross)}</s>}
          {eur(l.pay)}
        </span>
      </div>
      <ul className="ui-punkte ui-neben">
        {l.sessions.map((s: any, i: number) => (
          <li key={i}>
            {l.fixed ? "geladen: " : ""}
            {kw(s.kwh)} zu {ct(l.pr)}
            {s.act ? `, ${s.act.name} −${s.act.pct} %` : ""}
            {s.first
              ? `, erster Ladevorgang über ${eur(s.first.cost)}${s.first.got ? ` bringt ${eur(s.first.got)} ${s.first.a.name}` : ", keine Bonusstufe erreicht"}`
              : ""}
          </li>
        ))}
        {(l.abo ?? []).length > 0 && <li>mit Abo {l.abo.map((z: any) => z.sb.name).join(", ")}</li>}
        {l.rew.map((z: any, i: number) => (
          <li key={`r${i}`}>
            {z.a.name} einsetzen: −{eur(z.u)}
          </li>
        ))}
        {l.cb > 0.005 && (
          <li>
            Cashback {ct(l.cb / l.x)} je kWh: −{eur(l.cb)}, wird ausgezahlt
          </li>
        )}
        {l.crs.map((z: any, i: number) => (
          <li key={`c${i}`}>
            {z.c.kind === "voucher" ? `${z.k} × Gutschein über ${eur(+z.c.value)}` : z.c.name} einsetzen: −{eur(z.u)}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LadeplanerPlan({ r, rechnet, fehler, farbe, name, erledigt }: Props) {
  if (fehler) return <Hinweisbox art="fehler">Der Plan konnte nicht berechnet werden: {fehler}</Hinweisbox>;
  if (!r) {
    return (
      <Karte titel="Ergebnis">
        <div className="ui-leer">Der Plan wird berechnet …</div>
      </Karte>
    );
  }

  if (r.empty) {
    return (
      <Karte titel="Ergebnis">
        <div className="ui-leer">Trage bei den Angaben mindestens einen Ladebedarf mit Datum ein.</div>
      </Karte>
    );
  }

  if (r.infeasible) {
    return (
      <Karte titel="Ergebnis">
        <Hinweisbox art="fehler">
          Mit diesen Angaben gibt es keinen gültigen Plan. {(r.warn ?? []).join(" ")}
        </Hinweisbox>
      </Karte>
    );
  }

  const alle = [...r.credits, ...r.bonuses];
  const rest = alle.reduce((s, c) => s + c.keep, 0);
  const weg = alle.reduce((s, c) => s + c.lost, 0);
  const heute = isoLokal();
  const kauf = r.credits.filter((z: any) => z.kauf && z.price > 0);
  const abos = r.subRows ?? [];
  const naechster = r.days.find((t: any) => !t.done && t.d.date >= heute)?.d.id;
  return (
    <div className="ui-stapel" aria-busy={rechnet} style={rechnet ? { opacity: 0.6 } : undefined}>
      <Karte
        titel="Ergebnis"
        info={
          <p>
            Die Ersparnis vergleicht mit dem jeweils günstigsten Preis der verfügbaren Anbieter, ohne Guthaben, Aktionen
            und Abos. Restguthaben bleibt nach dem Plan übrig und lässt sich später nutzen.
          </p>
        }
        zusatz={rechnet ? "wird neu berechnet …" : `für ${kw(r.kwh)}`}
      >
        <Kennzahlen>
          <Kennzahl
            label="Zu zahlen"
            wert={eur(r.cash)}
            neben={r.fees > 0 ? `davon ${eur(r.fees)} Abo-Gebühren` : undefined}
          />
          <Kennzahl label="Ersparnis" wert={eur(r.base - r.cash)} neben={`statt ${eur(r.base)}`} />
          <Kennzahl label="Preis im Mittel" wert={r.kwh > 0 ? ct(r.cash / r.kwh) : "–"} neben="je kWh" />
          <Kennzahl
            label="Restguthaben"
            wert={eur(rest)}
            neben={weg > 0.005 ? `${eur(weg)} verfallen` : "nichts verfällt"}
          />
        </Kennzahlen>
        {(r.warn ?? []).length > 0 && <Hinweisbox>{r.warn.join(" ")}</Hinweisbox>}
      </Karte>
      <Karte titel="Ladeplan">
        {r.days.map((t: any) => {
          const offen = t.legs.some((l: any) => !l.fixed);
          return (
            <Klappzeile
              key={`${t.d.id}${t.d.id === naechster}`}
              auf={t.d.id === naechster}
              ruht={t.done}
              name={dtag(t.d.date)}
              wert={eur(t.pay)}
              neben={
                <>
                  {kw(t.d.e)}
                  {t.done ? ", erledigt" : t.partial ? ", teilweise erledigt" : ""}:{" "}
                  {t.legs.map((l: any, i: number) => (
                    <span key={i} style={{ whiteSpace: "nowrap" }}>
                      {i > 0 && ", "}
                      {l.sessions.length > 1 ? `${l.sessions.length} × ` : ""}
                      {l.p.name}
                    </span>
                  ))}
                </>
              }
            >
              {(t.subs ?? []).map((z: any, i: number) => (
                <div key={i} className="lp-stopp">
                  <div className="lp-stopp-kopf">
                    <strong>
                      <Punkt farbe={farbe(z.sb.provider)} />
                      Abo {name(z.sb.provider)} {z.sb.name} abschließen
                    </strong>
                    <span>{eur(z.fee)}</span>
                  </div>
                  <div className="ui-neben">
                    gilt bis {dlang(z.to)}, dann {ct(+z.sb.price)} je kWh
                  </div>
                </div>
              ))}
              {t.legs.map((l: any, i: number) => (
                <Stopp key={i} l={l} farbe={farbe(l.p.id)} />
              ))}
              {offen && t.d.date <= heute && (
                <button
                  type="button"
                  className="ui-btn"
                  style={{ marginTop: 8 }}
                  disabled={rechnet}
                  onClick={() => erledigt(t.d.id)}
                >
                  Als geladen eintragen
                </button>
              )}
            </Klappzeile>
          );
        })}
      </Karte>
      {(abos.length > 0 || kauf.length > 0) && (
        <Karte titel="Empfehlungen">
          {abos.map((z: any, i: number) =>
            z.terms.length === 0 ? (
              <Klappzeile
                key={i}
                ruht
                name={`Abo ${name(z.sb.provider)} ${z.sb.name}`}
                neben="lohnt sich im geplanten Zeitraum nicht"
              />
            ) : (
              z.terms.map((t: any, k: number) => (
                <Klappzeile
                  key={`${i}-${k}`}
                  punkt="#3d9142"
                  name={`Abo ${name(z.sb.provider)} ${z.sb.name} abschließen`}
                  neben={`ab ${dlang(t.from)}, läuft bis ${dlang(t.to)}${+z.sb.months <= 1 ? ", rechtzeitig vorher kündigen" : ""}`}
                  wert={eur(t.fee)}
                />
              ))
            ),
          )}
          {kauf.map((z: any, i: number) => (
            <Klappzeile
              key={`k${i}`}
              punkt={z.bought ? "#3d9142" : undefined}
              ruht={!z.bought}
              name={`${name(z.c.provider)}: ${z.c.name}${z.bought ? " kaufen" : ""}`}
              neben={z.bought ? `lohnt sich, ${eur(z.used)} davon sind verplant` : "Kauf lohnt sich nicht"}
              wert={eur(z.price)}
            />
          ))}
        </Karte>
      )}
      {(alle.length > 0 || r.actions.length > 0) && (
        <Karte titel="Guthaben und Aktionen">
          {r.credits
            .filter((z: any) => !(z.kauf && z.price > 0 && !z.bought))
            .map((z: any, i: number) => (
              <div key={i} className="lp-stopp">
                <strong>
                  {name(z.c.provider)}: {z.c.name}
                </strong>
                <Anteile w={[z.used, z.lost, z.keep]} />
                <div className="ui-neben">
                  {guthaben(z)}
                  {z.price > 0 && `, ${z.kauf ? "Kaufpreis" : "bezahlt"} ${eur(z.price)}`}
                </div>
              </div>
            ))}
          {r.bonuses.map((z: any, i: number) => (
            <div key={`b${i}`} className="lp-stopp">
              <strong>
                {name(z.a.provider)}: {z.a.name}
              </strong>
              {z.got ? (
                <>
                  <Anteile w={[z.used, z.lost, z.keep]} />
                  <div className="ui-neben">
                    {eur(z.got)} erhalten{z.date && ` am ${dlang(z.date)}`}, {guthaben(z)}
                  </div>
                </>
              ) : (
                <div className="ui-neben">im Plan nicht genutzt</div>
              )}
            </div>
          ))}
          {alle.length > 0 && (
            <div className="ui-legende">
              {TEILE.map(([f, l]) => (
                <span key={l}>
                  <Punkt farbe={f} />
                  {l}
                </span>
              ))}
            </div>
          )}
          {r.actions.map((z: any, i: number) => (
            <div key={`a${i}`} className="lp-stopp">
              <div className="lp-stopp-kopf">
                <strong>
                  {name(z.a.provider)}: {z.a.name}
                </strong>
                <span>
                  {z.used} von {+z.a.uses || 0}
                </span>
              </div>
              {z.a.to && <div className="ui-neben">gilt bis {dlang(z.a.to)}</div>}
            </div>
          ))}
        </Karte>
      )}
    </div>
  );
}
