// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was beim Tippen auf eine Kachel an die Geräte geht.
import type { HueGeraet } from "../../../server/src/gemeinsam/geraete/zustand";
import { befehl } from "../rahmen/server";
import type { RunningRule, SwitchableSrc, SceneAction } from "./kachelTypen";

// Befehle der Kacheln. Kurz danach werden die Zustände neu geladen.
export function schaltbefehle({
  loadData,
  rules,
  switchables,
  setHueDevs,
}: {
  loadData: () => void;
  rules: Map<string, RunningRule>;
  switchables: SwitchableSrc[];
  setHueDevs: React.Dispatch<React.SetStateAction<HueGeraet[]>>;
}) {
  const schicke = (pfad: string, body: unknown, was: string, ms = 800) =>
    void befehl(pfad, body, `${was} nicht ausgeführt`).then(() => setTimeout(loadData, ms));

  function triggerRule(id: string, start: boolean) {
    schicke(`api/rules/${id}/trigger`, { start }, `„${rules.get(id)?.name ?? "Regel"}“`, 0);
  }

  function schalteShelly(sourceId: string, on: boolean, channel?: number) {
    schicke(
      "api/switch/test",
      { sourceId, channel, on },
      `„${switchables.find((x) => x.id === sourceId)?.label ?? "Schalten"}“`,
    );
  }

  function schalteHue(sourceId: string, serviceId: string, on: boolean) {
    setHueDevs((prev) => prev.map((d) => (d.serviceId === serviceId ? { ...d, on } : d)));
    schicke("api/hue/switch", { sourceId, serviceId, on }, "Licht", 1200);
  }

  function faerbeHue(sourceId: string, serviceId: string, colorX: number, colorY: number) {
    schicke("api/hue/switch", { sourceId, serviceId, on: true, colorX, colorY }, "Lichtfarbe");
  }

  function dimmeHue(sourceId: string, serviceId: string, brightness: number) {
    schicke("api/hue/switch", { sourceId, serviceId, on: true, brightness }, "Helligkeit");
  }

  function schalteHm(sourceId: string, iseId: string, wert: boolean | number | string) {
    schicke("api/ccu/switch", { sourceId, iseId, wert }, "Schaltbefehl");
  }

  function setzeAlarm(sourceId: string, modus: string) {
    schicke("api/ccu/alarm", { sourceId, modus }, "Alarmanlage", 1500);
  }

  function setzeKlima(sourceId: string, feld: string, wert: unknown) {
    schicke("api/klima/set", { sourceId, feld, wert }, "Klimaanlage", 1500);
  }

  function setzeVallox(sourceId: string, feld: string, wert: unknown) {
    schicke("api/vallox/set", { sourceId, feld, wert }, "Lüftung", 1500);
  }

  function fuehreSzeneAus(actions: SceneAction[]) {
    for (const aktion of actions) {
      if (aktion.art === "shelly" && aktion.sourceId) {
        schalteShelly(aktion.sourceId, aktion.on === true, aktion.channel);
      } else if (aktion.art === "hue" && aktion.sourceId && aktion.serviceId) {
        schalteHue(aktion.sourceId, aktion.serviceId, aktion.on === true);
      } else if (aktion.art === "hmGroup" && aktion.sourceId && aktion.iseId) {
        schalteHm(
          aktion.sourceId,
          aktion.iseId,
          aktion.shutter === "up"
            ? 0
            : aktion.shutter === "down"
              ? 100
              : aktion.shutter === "stop"
                ? "stop"
                : aktion.on === true,
        );
      } else if (aktion.art === "alarm" && aktion.sourceId && aktion.alarmModus) {
        setzeAlarm(aktion.sourceId, aktion.alarmModus);
      }
    }
  }

  return {
    triggerRule,
    schalteShelly,
    schalteHue,
    dimmeHue,
    faerbeHue,
    schalteHm,
    setzeAlarm,
    schicke,
    fuehreSzeneAus,
    setzeKlima,
    setzeVallox,
  };
}
