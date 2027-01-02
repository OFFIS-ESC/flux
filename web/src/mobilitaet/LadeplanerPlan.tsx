// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ergebnis der Optimierung: was zu zahlen ist, wo an welchem Tag geladen wird und
// was mit Guthaben und Aktionen passiert.

import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Klappzeile, Punkt } from "../ui/Bausteine";
import { isoLokal } from "../ui/zeitraum";
import type {
  BonusBilanz,
  GuthabenBilanz,
  Ladestopp,
  Planergebnis,
} from "../../../server/src/gemeinsam/ladeplaner/plan";
import { cent, dlang, dtag, eur, kw } from "./ladeplanerDaten";

interface Props {
  ergebnis: Planergebnis | null;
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

const guthaben = (z: GuthabenBilanz | BonusBilanz) =>
  [`${eur(z.used)} eingesetzt`, z.lost > 0.005 && `${eur(z.lost)} verfällt`, z.keep > 0.005 && `${eur(z.keep)} übrig`]
    .filter(Boolean)
    .join(", ");

function Stopp({ ladestopp, farbe }: { ladestopp: Ladestopp; farbe: string }) {
  return (
    <div className="lp-stopp">
      <div className="lp-stopp-kopf">
        <strong>
          <Punkt farbe={farbe} />
          {ladestopp.p.name}
        </strong>
        <span>
          {ladestopp.pay < ladestopp.gross - 0.005 && <s>{eur(ladestopp.gross)}</s>}
          {eur(ladestopp.pay)}
        </span>
      </div>
      <ul className="ui-punkte ui-neben">
        {ladestopp.sessions.map((s, i) => (
          <li key={i}>
            {ladestopp.fixed ? "geladen: " : ""}
            {kw(s.kwh)} zu {cent(ladestopp.pr)}
            {s.act ? `, ${s.act.name} −${s.act.pct} %` : ""}
            {s.first
              ? `, erster Ladevorgang über ${eur(s.first.cost)}${s.first.got ? ` bringt ${eur(s.first.got)} ${s.first.a.name}` : ", keine Bonusstufe erreicht"}`
              : ""}
          </li>
        ))}
        {(ladestopp.abo ?? []).length > 0 && <li>mit Abo {ladestopp.abo!.map((z) => z.sb.name).join(", ")}</li>}
        {ladestopp.rew.map((z, i) => (
          <li key={`r${i}`}>
            {z.a.name} einsetzen: −{eur(z.u)}
          </li>
        ))}
        {ladestopp.cb > 0.005 && (
          <li>
            Cashback {cent(ladestopp.cb / ladestopp.x)} je kWh: −{eur(ladestopp.cb)}, wird ausgezahlt
          </li>
        )}
        {ladestopp.crs.map((z, i) => (
          <li key={`c${i}`}>
            {z.c.kind === "voucher" ? `${z.k} × Gutschein über ${eur(+z.c.value)}` : z.c.name} einsetzen: −{eur(z.u)}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LadeplanerPlan({ ergebnis, rechnet, fehler, farbe, name, erledigt }: Props) {
  if (fehler) return <Hinweisbox art="fehler">Der Plan konnte nicht berechnet werden: {fehler}</Hinweisbox>;
  if (!ergebnis) {
    return (
      <Karte titel="Ergebnis">
        <div className="ui-leer">Der Plan wird berechnet …</div>
      </Karte>
    );
  }

  if (ergebnis.empty) {
    return (
      <Karte titel="Ergebnis">
        <div className="ui-leer">Trage bei den Angaben mindestens einen Ladebedarf mit Datum ein.</div>
      </Karte>
    );
  }

  if (ergebnis.infeasible) {
    return (
      <Karte titel="Ergebnis">
        <Hinweisbox art="fehler">
          Mit diesen Angaben gibt es keinen gültigen Plan. {(ergebnis.warn ?? []).join(" ")}
        </Hinweisbox>
      </Karte>
    );
  }

  const alle = [...ergebnis.credits, ...ergebnis.bonuses];
  const rest = alle.reduce((s, c) => s + c.keep, 0);
  const weg = alle.reduce((s, c) => s + c.lost, 0);
  const heute = isoLokal();
  const kauf = ergebnis.credits.filter((z) => z.kauf && z.price > 0);
  const abos = ergebnis.subRows ?? [];
  const naechster = ergebnis.days.find((t) => !t.done && t.d.date >= heute)?.d.id;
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
        zusatz={rechnet ? "wird neu berechnet …" : `für ${kw(ergebnis.kwh)}`}
      >
        <Kennzahlen>
          <Kennzahl
            label="Zu zahlen"
            wert={eur(ergebnis.cash)}
            neben={ergebnis.fees > 0 ? `davon ${eur(ergebnis.fees)} Abo-Gebühren` : undefined}
          />
          <Kennzahl label="Ersparnis" wert={eur(ergebnis.base - ergebnis.cash)} neben={`statt ${eur(ergebnis.base)}`} />
          <Kennzahl
            label="Preis im Mittel"
            wert={ergebnis.kwh > 0 ? cent(ergebnis.cash / ergebnis.kwh) : "–"}
            neben="je kWh"
          />
          <Kennzahl
            label="Restguthaben"
            wert={eur(rest)}
            neben={weg > 0.005 ? `${eur(weg)} verfallen` : "nichts verfällt"}
          />
        </Kennzahlen>
        {(ergebnis.warn ?? []).length > 0 && <Hinweisbox>{ergebnis.warn.join(" ")}</Hinweisbox>}
      </Karte>
      <Karte titel="Ladeplan">
        {ergebnis.days.map((tag) => {
          const offen = tag.legs.some((l) => !l.fixed);
          return (
            <Klappzeile
              key={`${tag.d.id}${tag.d.id === naechster}`}
              auf={tag.d.id === naechster}
              ruht={tag.done}
              name={dtag(tag.d.date)}
              wert={eur(tag.pay)}
              neben={
                <>
                  {kw(tag.d.e)}
                  {tag.done ? ", erledigt" : tag.partial ? ", teilweise erledigt" : ""}:{" "}
                  {tag.legs.map((l, i) => (
                    <span key={i} style={{ whiteSpace: "nowrap" }}>
                      {i > 0 && ", "}
                      {l.sessions.length > 1 ? `${l.sessions.length} × ` : ""}
                      {l.p.name}
                    </span>
                  ))}
                </>
              }
            >
              {(tag.subs ?? []).map((abo, i) => (
                <div key={i} className="lp-stopp">
                  <div className="lp-stopp-kopf">
                    <strong>
                      <Punkt farbe={farbe(abo.sb.provider)} />
                      Abo {name(abo.sb.provider)} {abo.sb.name} abschließen
                    </strong>
                    <span>{eur(abo.fee)}</span>
                  </div>
                  <div className="ui-neben">
                    gilt bis {dlang(abo.to)}, dann {cent(+abo.sb.price)} je kWh
                  </div>
                </div>
              ))}
              {tag.legs.map((l, i) => (
                <Stopp key={i} ladestopp={l} farbe={farbe(l.p.id)} />
              ))}
              {offen && tag.d.date <= heute && (
                <button
                  type="button"
                  className="ui-btn"
                  style={{ marginTop: 8 }}
                  disabled={rechnet}
                  onClick={() => erledigt(tag.d.id)}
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
          {abos.map((abo, i) =>
            abo.terms.length === 0 ? (
              <Klappzeile
                key={i}
                ruht
                name={`Abo ${name(abo.sb.provider)} ${abo.sb.name}`}
                neben="lohnt sich im geplanten Zeitraum nicht"
              />
            ) : (
              abo.terms.map((t, k) => (
                <Klappzeile
                  key={`${i}-${k}`}
                  punkt="#3d9142"
                  name={`Abo ${name(abo.sb.provider)} ${abo.sb.name} abschließen`}
                  neben={`ab ${dlang(t.from)}, läuft bis ${dlang(t.to)}${+abo.sb.months <= 1 ? ", rechtzeitig vorher kündigen" : ""}`}
                  wert={eur(t.fee)}
                />
              ))
            ),
          )}
          {kauf.map((z, i) => (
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
      {(alle.length > 0 || ergebnis.actions.length > 0) && (
        <Karte titel="Guthaben und Aktionen">
          {ergebnis.credits
            .filter((z) => !(z.kauf && z.price > 0 && !z.bought))
            .map((eintrag, i) => (
              <div key={i} className="lp-stopp">
                <strong>
                  {name(eintrag.c.provider)}: {eintrag.c.name}
                </strong>
                <Anteile w={[eintrag.used, eintrag.lost, eintrag.keep]} />
                <div className="ui-neben">
                  {guthaben(eintrag)}
                  {eintrag.price > 0 && `, ${eintrag.kauf ? "Kaufpreis" : "bezahlt"} ${eur(eintrag.price)}`}
                </div>
              </div>
            ))}
          {ergebnis.bonuses.map((bonus, i) => (
            <div key={`b${i}`} className="lp-stopp">
              <strong>
                {name(bonus.a.provider)}: {bonus.a.name}
              </strong>
              {bonus.got ? (
                <>
                  <Anteile w={[bonus.used, bonus.lost, bonus.keep]} />
                  <div className="ui-neben">
                    {eur(bonus.got)} erhalten{bonus.date && ` am ${dlang(bonus.date)}`}, {guthaben(bonus)}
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
          {ergebnis.actions.map((aktion, i) => (
            <div key={`a${i}`} className="lp-stopp">
              <div className="lp-stopp-kopf">
                <strong>
                  {name(aktion.a.provider)}: {aktion.a.name}
                </strong>
                <span>
                  {aktion.used} von {Number(aktion.a.uses) || 0}
                </span>
              </div>
              {aktion.a.to && <div className="ui-neben">gilt bis {dlang(aktion.a.to)}</div>}
            </div>
          ))}
        </Karte>
      )}
    </div>
  );
}
