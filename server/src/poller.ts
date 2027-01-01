// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Der Poller liest alle Quellen im Takt und rechnet daraus aktuelle Werte, Tageswerte,
// Viertelstunden und Ausgabewerte. Die Teile liegen im Ordner poller/, hier steht nur,
// was der Rest von FLUX davon verwendet.

export {
  live,
  day,
  setCosts,
  saveEnergySettings,
  computeStrompreis,
  resetDrosselungen,
  resetDrosselungenForSource,
  resetHistory,
  deleteHistoryMonth,
  setSources,
  getSources,
  getSinks,
  setSinks,
  updateSharingConfig,
  getRooms,
  setRooms,
} from "./poller/zustand.js";

export { getLastRead, quellenFrisch, isStale, powerOf } from "./poller/messwerte.js";
export { getWasserSlotLiter } from "./poller/wasser.js";

export {
  getConsumerCurrentSlot,
  getPvCurrentSlot,
  currentViertelstunde,
  computeCurrentViertelstunde,
} from "./poller/viertelstunden.js";

export { currentDayHistory, newDay } from "./poller/tageswerte.js";

export {
  sinkFormulaVariables,
  evalSinkFormula,
  setCtFadeout,
  getCtFadeout,
  setCtNoAcCharge,
  getCtNoAcCharge,
  setCtNoAcDischarge,
  getCtNoAcDischarge,
  getSinkStatus,
  getSinkOutputPower,
  getDiscoverySinkPower,
  getDiscoverySinkInfo,
  getCtSinkInfo,
} from "./poller/senken.js";

export { getState, getDiagnostics } from "./poller/uebersicht.js";
export { broadcast, subscribe, startTimers, startPoller } from "./poller/takt.js";
