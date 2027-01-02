// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Entwurf des Anlagenmodells aus vorhandenen Quellen.
//
// Abgeleitet wird nur aus Rollen, Gerätetypen und Einstellungen, nie aus Namen. Was daraus nicht hervorgeht (Bauform,
// Wärmetauscher, Übergabe im Raum), bleibt offen. Der Entwurf ist ein Vorschlag, gültig wird er erst durch den Nutzer.

import type { PvAnlage } from "../strom/pvanlagen.js";
import type { SourceConfig } from "../quellen/sources.js";
import { wwArt } from "../waerme/warmwasser.js";
import {
  ARTEN,
  geruest,
  leereAnlage,
  type Anlage,
  type Art,
  type Teil,
  type Wert,
  type Ziel,
} from "../gemeinsam/anlage/modell.js";

export interface RaumInfo {
  name: string;
  ventil: number | null;
  geraete?: string[];
}

const sauber = (id: string) => id.replace(/[^\w-]/g, "_").slice(0, 70);
const zahl = (v: unknown): number | undefined => (Number(v) > 0 ? Number(v) : undefined);

// Eine Steckdose, die nur schaltet und nichts misst, ist kein Gerät der Anlage.
export const nurSchalter = (s: SourceConfig): boolean =>
  s.role === "consumer" &&
  s.switchable === true &&
  ["", "generic"].includes(s.deviceType ?? "") &&
  !s.wwArt &&
  !s.powerSourceId &&
  !(s.fields ?? []).some((f) => ["power", "energyTotal", "energyReturnTotal", "heatTotal"].includes(f.metric)) &&
  !(s.haZusatz ?? []).length;

// `auchInaktive` bezieht abgeschaltete Verbindungen ein, etwa einen Speicher, der im Winter ruht.
export function leiteAb(
  quellen: SourceConfig[],
  pvAnlagen: PvAnlage[] = [],
  raeume: RaumInfo[] = [],
  steuerbox = false,
  auchInaktive = false,
): Anlage {
  const verwendete = quellen.filter((s) => (auchInaktive || s.enabled !== false) && !nurSchalter(s));
  const anlage = leereAnlage();
  const von = new Map<string, Teil>();
  // Zwei Quellen für ein Gerät: Die eine liefert nur die Leistung der anderen.
  const nebenbei = new Map<string, string>();
  for (const s of verwendete) {
    if (s.subordinateOf) nebenbei.set(s.id, s.subordinateOf);
    if (s.powerSourceId) nebenbei.set(s.powerSourceId, s.id);
  }

  const teil = (
    art: Art,
    name: string,
    werte: Record<string, Wert | undefined>,
    ids: string[],
    zusatz: Partial<Teil> = {},
  ): Teil => {
    const teil: Teil = {
      id: ids.length
        ? `q_${sauber(ids[0])}${anlage.teile.some((y) => y.id === `q_${sauber(ids[0])}`) ? `_${art}` : ""}`
        : `q_${art}`,
      art,
      name: name.trim() || ARTEN[art].l,
      status: "betrieb",
      werte: Object.fromEntries(Object.entries(werte).filter(([, v]) => v !== undefined)) as Record<string, Wert>,
      ziele: [],
      abgeleitet: true,
      ...(ids.length ? { quellen: ids } : {}),
      ...zusatz,
    };

    anlage.teile.push(teil);
    for (const i of ids) von.set(i, teil);
    return teil;
  };

  const haupt = verwendete.filter((s) => !nebenbei.has(s.id));
  const rolle = (...r: string[]) => haupt.filter((s) => r.includes(s.role));

  // Strom
  const netz = rolle("grid", "gridEmu");
  const gateways = rolle("smgw");
  const anschluss =
    netz.length || gateways.length
      ? teil(
          "netz",
          "Netzanschluss",
          {},
          netz.map((s) => s.id),
        )
      : null;

  const teile = gateways.map((s) => teil("smgw", s.label, { han: true }, [s.id], { ziele: [{ zu: anschluss!.id }] }));
  if (steuerbox) {
    const t = teil("steuerbox", ARTEN.steuerbox.l, { weg: "eebus", an: "flux" }, ["eebus"]);
    if (teile.length === 1) teile[0].ziele.push({ zu: t.id });
  }
  const pv = rolle("pv");
  const vergeben = new Set<string>();
  for (const p of pvAnlagen) {
    const ids = pv.filter((s) => p.sourceIds?.includes(s.id)).map((s) => s.id);
    if (!ids.length && !p.strings?.length) continue;
    ids.forEach((i) => vergeben.add(i));
    const kwp = Math.round((p.strings ?? []).reduce((n, s) => n + (s.moduleCount * s.moduleWp) / 1000, 0) * 100) / 100;
    teil("pv", p.name, { kwp: zahl(kwp) }, ids.length ? ids : [p.id]);
  }

  for (const s of pv) if (!vergeben.has(s.id)) teil("pv", s.label, {}, [s.id]);
  const imDc = new Set(
    rolle("dcBattery")
      .flatMap((s) => [s.dcLinkedPv, s.dcLinkedBatteryOut, s.dcLinkedCharger])
      .filter((x): x is string => !!x),
  );

  for (const s of rolle("acBattery")) teil("batterie", s.label, { kopplung: "ac" }, [s.id]);
  for (const s of rolle("dcBattery")) {
    const t = teil("batterie", s.label, { kopplung: s.dcLinkedPv ? "dc" : "ac" }, [
      s.id,
      ...[s.dcLinkedBatteryOut, s.dcLinkedCharger].filter((x): x is string => !!x),
    ]);
    const p = s.dcLinkedPv && von.get(s.dcLinkedPv);
    if (p && p.art === "pv" && !p.ziele.some((z) => z.zu === t.id)) p.ziele.push({ zu: t.id });
  }

  const aus = rolle("batteryOut").filter((s) => !imDc.has(s.id));
  const ein = rolle("batteryIn").filter((s) => !imDc.has(s.id));
  if (aus.length === 1 && ein.length === 1) {
    teil("batterie", aus[0].label, {}, [aus[0].id, ein[0].id]);
  } else {
    for (const s of [...aus, ...ein]) teil("batterie", s.label, {}, [s.id]);
  }

  // Wärme: erst die Speicher, damit die Erzeuger darauf zeigen können
  const tanks = rolle("waterTank").map((s) =>
    teil("speicher", s.label, { inhalt: "trinkwasser", liter: zahl(s.speicherLiter) }, [s.id]),
  );
  const brennstoff = rolle("brennstoff");
  const heizt: Teil[] = [];
  const anTank = (t: Teil) => {
    if (tanks.length === 1 && !t.ziele.some((z) => z.zu === tanks[0].id)) t.ziele.push({ zu: tanks[0].id });
  };
  let zonen = 0;
  for (const quelle of rolle("consumer")) {
    const art = wwArt(quelle);
    if (quelle.deviceType === "heatpump") {
      const hm = String(quelle.wpAnbindung ?? "").startsWith("heishamon");
      if (hm) zonen = Math.max(zonen, Number(quelle.heishaZonen) || 0);
      const t = teil("waermepumpe", quelle.label, { quelle: hm ? "luft" : undefined }, [quelle.id]);
      heizt.push(t);
      if (art === "wp") anTank(t);
    } else if (art === "heizstab") {
      const t = teil("heizstab", quelle.label, {}, [quelle.id]);
      anTank(t);
      if (quelle.wwAuchHeizung) heizt.push(t);
    } else if (art === "solar") {
      anTank(teil("solarthermie", quelle.label, {}, [quelle.id]));
    } else if (art === "wp") {
      const t = teil("waermepumpe", quelle.label, {}, [quelle.id]);
      anTank(t);
      if (quelle.wwAuchHeizung) heizt.push(t);
    } else if (art === "gas" || art === "oel" || art === "fernwaerme" || art === "sonstig") {
      const erzeuger =
        art === "fernwaerme"
          ? teil("fernwaerme", quelle.label, {}, [quelle.id])
          : art === "sonstig"
            ? teil("anderes", quelle.label, {}, [quelle.id])
            : teil("kessel", quelle.label, { brennstoff: art }, [quelle.id]);

      anTank(erzeuger);
      if (quelle.wwAuchHeizung || brennstoff.some((b) => b.bsErzeuger === quelle.id)) heizt.push(erzeuger);
    } else if (quelle.deviceType === "climate") {
      teil("klima", quelle.label, {}, [quelle.id], { ziele: [{ zu: "raeume" }] });
    } else if (quelle.deviceType === "car") {
      teil("wallbox", quelle.label, {}, [quelle.id]);
    } else {
      teil("verbraucher", quelle.label, {}, [quelle.id], quelle.room ? { raum: quelle.room } : {});
    }
  }

  for (const quelle of brennstoff) {
    // Zähler und Kessel sind zwei Quellen, aber ein Gerät.
    const kessel = quelle.bsErzeuger ? von.get(quelle.bsErzeuger) : undefined;
    const art = quelle.bsArt ?? "gas";
    const werte =
      art === "fernwaerme"
        ? { leistung: zahl(quelle.bsLeistungKw) }
        : {
            brennstoff: art,
            leistung: zahl(quelle.bsLeistungKw),
            kleinste: zahl(quelle.bsMinKw),
            brennwert: quelle.bsBrennwert,
          };
    const erzeuger = kessel ?? teil(art === "fernwaerme" ? "fernwaerme" : "kessel", quelle.label, werte, [quelle.id]);
    if (kessel) {
      erzeuger.quellen!.push(quelle.id);
      von.set(quelle.id, erzeuger);
      for (const [k, v] of Object.entries(werte)) {
        if (v !== undefined && erzeuger.werte[k] == null && ARTEN[erzeuger.art].felder.some((f) => f.k === k))
          erzeuger.werte[k] = v;
      }
    }

    if (!heizt.includes(erzeuger)) heizt.push(erzeuger);
    if (zahl(quelle.bsWwAnteil) || (quelle.fields ?? []).some((f) => f.zweck === "wwBetrieb")) anTank(erzeuger);
    if (quelle.bsMessung === "fuellstand") {
      const inhalt = {
        oel: "oel",
        fluessiggas: "fluessiggas",
        pellets: "pellets",
        scheitholz: "holz",
        hackschnitzel: "holz",
      }[art as string];

      if (inhalt) {
        teil("lager", ARTEN.lager.l, { inhalt: inhalt }, [`${quelle.id}_lager`], {
          ziele: erzeuger.art === "kessel" ? [{ zu: erzeuger.id }] : [],
        });
      }
    }
  }

  // Thermostate, die ihre Ventilöffnung melden, sind eine Einzelraumregelung. Räume mit Thermostat stehen in jedem Fall
  // im Entwurf.
  const geregelt = raeume.filter((r) => r.ventil != null);
  const kreise: Teil[] = [];
  if (heizt.length) {
    for (let i = 0; i < Math.max(1, zonen); i++) {
      kreise.push(
        teil("heizkreis", `Heizkreis ${i + 1}`, geregelt.length ? { raumregelung: "einzelraum" } : {}, [], {
          id: `q_heizkreis_${i + 1}`,
        }),
      );
    }
  }

  for (const t of heizt) for (const k of kreise) t.ziele.push({ zu: k.id });
  if (kreise.length === 1) {
    for (const [i, r] of raeume.entries()) {
      const t = teil("raum", r.name, {}, [], {
        id: `q_raum_${i + 1}`,
        ...(r.geraete?.length ? { fuehler: r.geraete } : {}),
      });
      kreise[0].ziele.push({ zu: t.id });
    }
  }

  // Kühlen, Laden, Wasser
  for (const s of rolle("mitsubishiAc")) teil("klima", s.label, {}, [s.id], { ziele: [{ zu: "raeume" }] });
  for (const s of rolle("vallox")) {
    teil("lueftung", s.label, { bauart: "zentral" }, [s.id], { ziele: [{ zu: "raeume" }] });
  }
  for (const s of rolle("evcc")) teil("wallbox", s.label, {}, [s.id]);
  const boxen = anlage.teile.filter((t) => t.art === "wallbox");
  for (const s of rolle("pleosVehicle")) {
    const t = teil("fahrzeug", s.label, {}, [s.id]);
    if (boxen.length === 1) boxen[0].ziele.push({ zu: t.id } as Ziel);
  }
  for (const s of rolle("water")) teil("wasser", s.label, {}, [s.id]);
  for (const s of rolle("airSensor")) if (s.luftOrt === "aussen") teil("aussen", s.label, {}, [s.id]);

  const fertig = geruest(anlage);
  const zapf = fertig.teile.find((t) => t.art === "zapfstellen");
  if (zapf) for (const t of tanks) t.ziele.push({ zu: zapf.id });
  // Auch Zapfstellen und Heizkreise aus dem Gerüst gehören zum Entwurf. Feste IDs, damit er bei jedem Aufruf gleich
  // ist.
  if (zapf && zapf.id !== "q_zapfstellen") {
    const alt = zapf.id;
    for (const t of fertig.teile) for (const z of t.ziele) if (z.zu === alt) z.zu = "q_zapfstellen";
    zapf.id = "q_zapfstellen";
  }

  return { ...fertig, teile: fertig.teile.map((t) => ({ ...t, abgeleitet: true })) };
}
